import { amountPaid, balanceDue, invoiceStatus } from './status';
import type { Invoice, InvoiceStatus, ISODate, Paise } from './types';

export interface InvoiceSummary {
  /** Owed on issued invoices that are not yet settled, overdue included. */
  outstanding: Paise;
  /** The part of `outstanding` that is past its due date. */
  overdue: Paise;
  /** Payments received on issued invoices. */
  collected: Paise;
  counts: Record<InvoiceStatus, number>;
}

/** Dashboard totals for a list of invoices on a given day. Drafts and cancelled invoices count only in `counts`. */
export function summarize(invoices: readonly Invoice[], today: ISODate): InvoiceSummary {
  const summary: InvoiceSummary = {
    outstanding: 0,
    overdue: 0,
    collected: 0,
    counts: { draft: 0, cancelled: 0, paid: 0, partially_paid: 0, due: 0, overdue: 0 },
  };
  for (const invoice of invoices) {
    const status = invoiceStatus(invoice, today);
    summary.counts[status] += 1;
    if (status === 'draft' || status === 'cancelled') continue;
    summary.collected += amountPaid(invoice);
    const balance = balanceDue(invoice);
    summary.outstanding += balance;
    if (status === 'overdue') summary.overdue += balance;
  }
  return summary;
}
