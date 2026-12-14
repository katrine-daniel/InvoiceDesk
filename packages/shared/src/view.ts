import { invoiceTotals } from './gst';
import { balanceDue, daysOverdue, invoiceStatus } from './status';
import type { Invoice, InvoiceStatus, ISODate, Paise, TaxBreakdown } from './types';

/** One invoice as screens and the API show it: the stored data plus everything worked out from it. */
export interface InvoiceView {
  id: string;
  number: string;
  customerName: string;
  issueDate: ISODate;
  dueDate: ISODate;
  status: InvoiceStatus;
  totals: TaxBreakdown;
  /** Still owed; 0 for drafts and cancelled invoices. */
  balanceDue: Paise;
  daysOverdue: number;
}

export function invoiceView(invoice: Invoice, today: ISODate): InvoiceView {
  return {
    id: invoice.id,
    number: invoice.number,
    customerName: invoice.customerName,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    status: invoiceStatus(invoice, today),
    totals: invoiceTotals(invoice.lines, invoice.supplyType),
    balanceDue: invoice.state === 'issued' ? balanceDue(invoice) : 0,
    daysOverdue: daysOverdue(invoice, today),
  };
}

/** Every status, in the order screens list them. */
export const INVOICE_STATUSES: readonly InvoiceStatus[] = [
  'overdue',
  'due',
  'partially_paid',
  'paid',
  'draft',
  'cancelled',
];

export function isInvoiceStatus(value: string): value is InvoiceStatus {
  return (INVOICE_STATUSES as readonly string[]).includes(value);
}
