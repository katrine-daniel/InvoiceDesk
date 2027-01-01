import { z } from 'zod';
import { isValidISODate } from './dates';
import { creditNoteTotals } from './credit-notes';
import { invoiceTotals } from './gst';
import type { Invoice, ISODate, Paise } from './types';

/**
 * Customer statement: a ledger of what one customer was invoiced, credited and paid in a period, with the
 * balance brought forward from before it and the balance at its end. Only sent invoices count: drafts are
 * not owed yet, and a cancelled invoice never had payments and owes nothing.
 */

const MAX_STATEMENT_DAYS = 2 * 366;

/** GET /customers/:id/statement: an optional `from`/`to` range of up to two years. */
export const statementQuerySchema = z
  .object({
    from: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
    to: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (!q.from !== !q.to) {
      ctx.addIssue({ code: 'custom', message: 'Send both from and to, or neither', path: [q.from ? 'to' : 'from'] });
      return;
    }
    if (q.from && q.to) {
      const days = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
      if (days < 0) ctx.addIssue({ code: 'custom', message: 'from must not be after to', path: ['from'] });
      else if (days >= MAX_STATEMENT_DAYS)
        ctx.addIssue({ code: 'custom', message: 'A statement covers at most two years', path: ['to'] });
    }
  });
export type StatementQuery = z.infer<typeof statementQuerySchema>;

/** The range a valid query asks for; by default the Indian financial year so far (from 1 April) up to today. */
export function statementRange(query: StatementQuery, today: ISODate): { from: ISODate; to: ISODate } {
  if (query.from && query.to) return { from: query.from, to: query.to };
  const [y, m] = today.split('-').map(Number) as [number, number];
  const startYear = m >= 4 ? y : y - 1;
  return { from: `${startYear}-04-01`, to: today };
}

export type StatementEntryKind = 'invoice' | 'credit_note' | 'payment';

export interface StatementEntry {
  date: ISODate;
  kind: StatementEntryKind;
  invoiceId: string;
  invoiceNumber: string;
  /** Set on credit note entries. */
  creditNoteNumber?: string;
  /** What the customer owes more (an invoice). */
  debit: Paise;
  /** What the customer paid (a payment) or was credited (a credit note). */
  credit: Paise;
  /** What the customer owes after this entry. */
  balance: Paise;
}

export interface CustomerStatement {
  from: ISODate;
  to: ISODate;
  customer: { id: string; name: string };
  /** Owed at the start of `from`: invoices before it less credit notes and payments before it. */
  openingBalance: Paise;
  entries: StatementEntry[];
  totalInvoiced: Paise;
  totalCredited: Paise;
  totalReceived: Paise;
  /** Owed at the end of `to`. */
  closingBalance: Paise;
}

export interface StatementInput {
  from: ISODate;
  to: ISODate;
  customer: { id: string; name: string };
  /** The customer's invoices of any date and state; the ones that do not count are skipped here. */
  invoices: readonly Invoice[];
}

const KIND_ORDER: Record<StatementEntryKind, number> = { invoice: 0, credit_note: 1, payment: 2 };

export function buildCustomerStatement({ from, to, customer, invoices }: StatementInput): CustomerStatement {
  let openingBalance = 0;
  const rows: Omit<StatementEntry, 'balance'>[] = [];

  for (const invoice of invoices) {
    if (invoice.state !== 'sent') continue;
    const ref = { invoiceId: invoice.id, invoiceNumber: invoice.number };
    const total = invoiceTotals(invoice.items, invoice.supplyType).total;
    if (invoice.issueDate < from) openingBalance += total;
    else if (invoice.issueDate <= to)
      rows.push({ ...ref, date: invoice.issueDate, kind: 'invoice', debit: total, credit: 0 });

    for (const note of invoice.credits ?? []) {
      const amount = creditNoteTotals(note.items, invoice.supplyType).total;
      if (note.date < from) openingBalance -= amount;
      else if (note.date <= to)
        rows.push({
          ...ref,
          ...(note.number ? { creditNoteNumber: note.number } : {}),
          date: note.date,
          kind: 'credit_note',
          debit: 0,
          credit: amount,
        });
    }

    for (const payment of invoice.payments) {
      if (payment.date < from) openingBalance -= payment.amount;
      else if (payment.date <= to)
        rows.push({ ...ref, date: payment.date, kind: 'payment', debit: 0, credit: payment.amount });
    }
  }

  // By date; on one day an invoice comes before its credit notes and the payments made against it, then by
  // invoice number.
  rows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.invoiceNumber.localeCompare(b.invoiceNumber, 'en', { numeric: true }),
  );

  let balance = openingBalance;
  let totalInvoiced = 0;
  let totalCredited = 0;
  let totalReceived = 0;
  const entries = rows.map((row) => {
    balance += row.debit - row.credit;
    totalInvoiced += row.debit;
    if (row.kind === 'credit_note') totalCredited += row.credit;
    else totalReceived += row.credit;
    return { ...row, balance };
  });

  return {
    from,
    to,
    customer,
    openingBalance,
    entries,
    totalInvoiced,
    totalCredited,
    totalReceived,
    closingBalance: balance,
  };
}
