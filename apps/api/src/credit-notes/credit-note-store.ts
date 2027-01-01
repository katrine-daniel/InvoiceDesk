import { fromISODate, invoiceDetails, toCoreInvoice, toISODate, type PrismaClient } from '@invoicedesk/db';
import {
  formatCreditNoteNumber,
  GST_RATES,
  type CreditNoteItem,
  type CreditNoteProblem,
  type CreditNoteRecord,
  type GstRate,
  type Invoice,
  type ISODate,
} from '@invoicedesk/shared';

export interface NewCreditNote {
  date: ISODate;
  reason: string;
  items: CreditNoteItem[];
  createdById: string;
}

/** A credit note as stored: its lines without the GST worked out on them. */
export type StoredCreditNote = Omit<CreditNoteRecord, 'items' | 'totals'> & { items: CreditNoteItem[] };

export type IssueCreditNoteResult =
  | { status: 'issued'; creditNoteId: string; number: string }
  | { status: 'refused'; problem: CreditNoteProblem }
  | { status: 'not_found' };

/**
 * Credit notes of one business's invoices. Every method takes the business id; an invoice of another business
 * is treated exactly like one that does not exist. Tests use an in-memory version.
 */
export interface CreditNoteStore {
  /** The invoice's credit notes, oldest first, or null when there is no such invoice in the business. */
  list(businessId: string, invoiceId: string): Promise<StoredCreditNote[] | null>;
  /**
   * Issues a credit note under the business's next credit note number if `check` finds nothing wrong with it.
   * The invoice is locked while `check` runs and the note is inserted, so a credit note and a payment made at
   * the same moment are checked one after the other and never take the balance below zero.
   */
  issue(
    businessId: string,
    invoiceId: string,
    note: NewCreditNote,
    check: (invoice: Invoice) => CreditNoteProblem | null,
  ): Promise<IssueCreditNoteResult>;
}

export const CREDIT_NOTE_STORE = Symbol('CREDIT_NOTE_STORE');

function toGstRate(rate: number): GstRate {
  if (!(GST_RATES as readonly number[]).includes(rate)) throw new RangeError(`Unsupported GST rate: ${rate}%`);
  return rate as GstRate;
}

/** Reads and writes credit notes in PostgreSQL. */
export class PrismaCreditNoteStore implements CreditNoteStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, invoiceId: string): Promise<StoredCreditNote[] | null> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, businessId },
      select: {
        creditNotes: {
          orderBy: [{ date: 'asc' }, { number: 'asc' }],
          include: { items: { orderBy: { position: 'asc' } }, createdBy: { select: { name: true } } },
        },
      },
    });
    if (!invoice) return null;
    return invoice.creditNotes.map((note) => ({
      id: note.id,
      number: note.number,
      date: toISODate(note.date),
      reason: note.reason,
      items: note.items.map((item) => ({
        description: item.description,
        amount: item.amount,
        gstRate: toGstRate(item.gstRate),
      })),
      createdBy: note.createdBy?.name ?? null,
      createdAt: note.createdAt.toISOString(),
    }));
  }

  issue(
    businessId: string,
    invoiceId: string,
    note: NewCreditNote,
    check: (invoice: Invoice) => CreditNoteProblem | null,
  ): Promise<IssueCreditNoteResult> {
    return this.prisma.$transaction(async (tx) => {
      // The same row lock payments take: whichever comes second sees the first when it reads the invoice.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} AND "businessId" = ${businessId} FOR UPDATE`;
      if (locked.length === 0) return { status: 'not_found' as const };
      const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceDetails });
      const problem = check(toCoreInvoice(row));
      if (problem) return { status: 'refused' as const, problem };
      // The UPDATE locks the business row, so two credit notes issued at once never share a number.
      const business = await tx.business.update({
        where: { id: businessId },
        data: { nextCreditNoteNumber: { increment: 1 } },
        select: { nextCreditNoteNumber: true },
      });
      const number = formatCreditNoteNumber(business.nextCreditNoteNumber - 1);
      const created = await tx.creditNote.create({
        data: {
          businessId,
          invoiceId,
          number,
          date: fromISODate(note.date),
          reason: note.reason,
          createdById: note.createdById,
          items: {
            create: note.items.map((item, i) => ({
              position: i + 1,
              description: item.description,
              amount: item.amount,
              gstRate: item.gstRate,
            })),
          },
        },
        select: { id: true },
      });
      return { status: 'issued' as const, creditNoteId: created.id, number };
    });
  }
}
