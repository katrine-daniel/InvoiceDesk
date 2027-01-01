import { amountCredited } from './credit-notes';
import { daysBetween } from './dates';
import { invoiceTotals } from './gst';
import type { Invoice, InvoiceStatus, ISODate, Paise } from './types';

export function amountPaid(invoice: Pick<Invoice, 'payments'>): Paise {
  return invoice.payments.reduce((sum, p) => sum + p.amount, 0);
}

/**
 * What is still owed on the invoice: the total less payments and credit notes; never below zero, even if the
 * customer overpaid.
 */
export function balanceDue(invoice: Pick<Invoice, 'items' | 'payments' | 'supplyType' | 'credits'>): Paise {
  const total = invoiceTotals(invoice.items, invoice.supplyType).total;
  return Math.max(0, total - amountPaid(invoice) - amountCredited(invoice));
}

/**
 * Payment status on a given day. Drafts and cancelled invoices keep their state; a sent invoice
 * is paid once fully settled (by payments and credit notes), overdue once its due date has passed with money still owed, and
 * otherwise partially paid or simply due.
 */
export function invoiceStatus(invoice: Invoice, today: ISODate): InvoiceStatus {
  if (invoice.state === 'draft') return 'draft';
  if (invoice.state === 'cancelled') return 'cancelled';
  if (balanceDue(invoice) === 0) return 'paid';
  if (daysBetween(invoice.dueDate, today) > 0) return 'overdue';
  return amountPaid(invoice) > 0 ? 'partially_paid' : 'due';
}

/** Days past the due date, or 0 when the invoice is not overdue. */
export function daysOverdue(invoice: Invoice, today: ISODate): number {
  return invoiceStatus(invoice, today) === 'overdue' ? daysBetween(invoice.dueDate, today) : 0;
}
