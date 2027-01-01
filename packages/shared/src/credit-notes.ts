import { z } from 'zod';
import { isValidISODate } from './dates';
import { lineTax } from './gst';
import { formatINR } from './money';
import {
  GST_RATES,
  type CreditNoteItem,
  type GstRate,
  type Invoice,
  type InvoiceStatus,
  type ISODate,
  type Paise,
  type SupplyType,
  type TaxBreakdown,
} from './types';

/**
 * Credit notes: a document issued against a sent invoice that takes part of it back (goods returned, a
 * price corrected, a discount given afterwards). Each line gives a taxable amount at one of the invoice's GST
 * rates; the GST on it is worked out exactly like an invoice item, so the credit note lowers both what the
 * customer owes and the output tax of the month it is dated in.
 */

export const CREDIT_NOTE_PREFIX = 'CN';

/** CN-0001, CN-0002, … numbered per business, separately from invoices. */
export function formatCreditNoteNumber(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new RangeError(`Not a valid credit note sequence: ${sequence}`);
  return `${CREDIT_NOTE_PREFIX}-${String(sequence).padStart(4, '0')}`;
}

/** GST on one credit note line: the amount is the taxable value, as one unit of an invoice item would be. */
export function creditLineTax(item: CreditNoteItem, supplyType: SupplyType): TaxBreakdown {
  return lineTax(
    { description: item.description, quantity: 1, unitPrice: item.amount, gstRate: item.gstRate },
    supplyType,
  );
}

const ZERO: TaxBreakdown = { subtotal: 0, discount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };

export function creditNoteTotals(items: readonly CreditNoteItem[], supplyType: SupplyType): TaxBreakdown {
  return items.reduce((sum, item) => {
    const t = creditLineTax(item, supplyType);
    return {
      subtotal: sum.subtotal + t.subtotal,
      discount: sum.discount + t.discount,
      taxable: sum.taxable + t.taxable,
      cgst: sum.cgst + t.cgst,
      sgst: sum.sgst + t.sgst,
      igst: sum.igst + t.igst,
      total: sum.total + t.total,
    };
  }, ZERO);
}

/** Everything credited on the invoice so far, GST included. */
export function amountCredited(invoice: Pick<Invoice, 'credits' | 'supplyType'>): Paise {
  return (invoice.credits ?? []).reduce((sum, note) => sum + creditNoteTotals(note.items, invoice.supplyType).total, 0);
}

/** The taxable value per GST rate: of the invoice's items, or of every line credited against it. */
function taxableByRate(lines: readonly { gstRate: GstRate; taxable: Paise }[]): Map<GstRate, Paise> {
  const map = new Map<GstRate, Paise>();
  for (const line of lines) map.set(line.gstRate, (map.get(line.gstRate) ?? 0) + line.taxable);
  return map;
}

/** ₹10 crore on one line is far above a small business's invoices and keeps sums safe integers. */
export const MAX_CREDIT_LINE: Paise = 10_000_000_00;
export const MAX_CREDIT_LINES = 20;

/** POST /invoices/:id/credit-notes. Amounts are taxable values in paise, before GST. */
export const createCreditNoteSchema = z
  .object({
    date: z.string().refine(isValidISODate, { message: 'Enter the credit note date' }),
    reason: z.string().trim().min(1, 'Say why the credit note is issued').max(300),
    items: z
      .array(
        z
          .object({
            description: z.string().trim().min(1, 'Describe what is credited').max(200),
            amount: z
              .number({ message: 'Enter the amount before GST' })
              .int('Amounts are whole paise')
              .positive('The amount must be more than zero')
              .max(MAX_CREDIT_LINE, 'That amount is too large'),
            gstRate: z
              .number({ message: 'Choose a GST rate' })
              .refine((r) => (GST_RATES as readonly number[]).includes(r), { message: 'Choose 0, 5, 12, 18 or 28%' }),
          })
          .strict(),
      )
      .min(1, 'Add at least one line')
      .max(MAX_CREDIT_LINES, `A credit note has at most ${MAX_CREDIT_LINES} lines`),
  })
  .strict();
export type CreateCreditNoteInput = z.infer<typeof createCreditNoteSchema>;

/** The lines of a valid request, typed as credit note items (the schema has already checked each rate). */
export function creditNoteItems(input: CreateCreditNoteInput): CreditNoteItem[] {
  return input.items.map((item) => ({
    description: item.description,
    amount: item.amount,
    gstRate: item.gstRate as GstRate,
  }));
}

export type CreditNoteProblem = { field: 'invoice' | 'date' | 'items'; message: string };

/**
 * The rules a credit note must meet on top of its shape: only a sent invoice with money still owed takes
 * one (InvoiceDesk does not pay refunds), the date lies between the invoice date and today, every line uses a
 * GST rate found on the invoice, no rate is credited beyond the invoice's taxable value at that rate (counting
 * earlier credit notes), and the whole note is no more than the balance due.
 */
export function checkCreditNote(
  invoice: Pick<Invoice, 'state' | 'issueDate' | 'supplyType' | 'items' | 'credits'>,
  balance: Paise,
  note: { date: ISODate; items: readonly CreditNoteItem[] },
  today: ISODate,
): CreditNoteProblem | null {
  if (invoice.state !== 'sent') {
    return {
      field: 'invoice',
      message:
        invoice.state === 'draft'
          ? 'A draft can still be edited; send the invoice before crediting it'
          : 'A cancelled invoice cannot be credited',
    };
  }
  if (balance === 0)
    return { field: 'invoice', message: 'Nothing is owed on this invoice, so there is nothing left to credit' };
  if (note.date < invoice.issueDate)
    return { field: 'date', message: 'The credit note date cannot be before the invoice date' };
  if (note.date > today) return { field: 'date', message: 'The credit note date cannot be in the future' };

  const invoiced = taxableByRate(
    invoice.items.map((item) => ({ gstRate: item.gstRate, taxable: lineTax(item, invoice.supplyType).taxable })),
  );
  const credited = taxableByRate(
    [...(invoice.credits ?? []).flatMap((c) => c.items), ...note.items].map((item) => ({
      gstRate: item.gstRate,
      taxable: item.amount,
    })),
  );
  for (const [rate, taxable] of credited) {
    const limit = invoiced.get(rate);
    if (limit === undefined) return { field: 'items', message: `The invoice has no items at ${rate}% GST` };
    if (taxable > limit) {
      const earlier = taxable - note.items.filter((i) => i.gstRate === rate).reduce((s, i) => s + i.amount, 0);
      return {
        field: 'items',
        message: `That credits more than the ${formatINR(Math.max(0, limit - earlier))} left before GST on the ${rate}% items`,
      };
    }
  }

  const total = creditNoteTotals(note.items, invoice.supplyType).total;
  if (total > balance) return { field: 'items', message: `That is more than the balance due of ${formatINR(balance)}` };
  return null;
}

/** One credit note line as the API returns it, with its own GST. */
export interface CreditNoteLineView extends CreditNoteItem {
  totals: TaxBreakdown;
}

/** A stored credit note as the API returns it. */
export interface CreditNoteRecord {
  id: string;
  number: string;
  date: ISODate;
  reason: string;
  items: CreditNoteLineView[];
  totals: TaxBreakdown;
  /** Name of the user who issued it, when known. */
  createdBy: string | null;
  createdAt: string;
}

/** GET and POST /invoices/:id/credit-notes: the invoice's credit notes and where its balance stands. */
export interface InvoiceCreditNotes {
  invoiceId: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  total: Paise;
  credited: Paise;
  amountPaid: Paise;
  balanceDue: Paise;
  creditNotes: CreditNoteRecord[];
}

/** Adds each line's GST and the note's totals to a stored credit note. */
export function creditNoteRecord(
  note: Omit<CreditNoteRecord, 'items' | 'totals'> & { items: readonly CreditNoteItem[] },
  supplyType: SupplyType,
): CreditNoteRecord {
  return {
    ...note,
    items: note.items.map((item) => ({ ...item, totals: creditLineTax(item, supplyType) })),
    totals: creditNoteTotals(note.items, supplyType),
  };
}
