import { z } from 'zod';
import { isValidISODate } from './dates';
import { formatINR } from './money';
import type { InvoiceStatus, ISODate, Paise } from './types';

/**
 * Payments against sent invoices: what the API accepts when a payment is recorded, the checks that keep a
 * balance from going below zero, and the payment history with a running balance.
 */

export const PAYMENT_METHODS = ['cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  card: 'Card',
  other: 'Other',
};

/** ₹10 crore in one payment is far above a small business's invoices and keeps sums safe integers. */
export const MAX_PAYMENT: Paise = 10_000_000_00;

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

/** POST /invoices/:id/payments. The amount is in paise. */
export const recordPaymentSchema = z
  .object({
    date: z.string().refine(isValidISODate, { message: 'Enter the payment date' }),
    amount: z
      .number({ message: 'Enter the amount received' })
      .int('Amounts are whole paise')
      .positive('The amount must be more than zero')
      .max(MAX_PAYMENT, 'That amount is too large'),
    method: z.enum(PAYMENT_METHODS, { message: 'Choose how the money was paid' }),
    reference: z.preprocess(emptyToUndefined, z.string().trim().max(100).nullable().optional()),
    notes: z.preprocess(emptyToUndefined, z.string().trim().max(500).nullable().optional()),
  })
  .strict();
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

/** A stored payment as the API returns it. */
export interface PaymentRecord {
  id: string;
  date: ISODate;
  amount: Paise;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  /** Name of the user who recorded it, when known. */
  recordedBy: string | null;
  recordedAt: string;
}

/** One line of the payment history: the payment and what was still owed after it. */
export interface PaymentHistoryEntry extends PaymentRecord {
  balanceAfter: Paise;
}

/** GET /invoices/:id/payments. */
export interface PaymentHistory {
  invoiceId: string;
  total: Paise;
  /** Taken off the total by credit notes, GST included. */
  credited: Paise;
  amountPaid: Paise;
  balanceDue: Paise;
  payments: PaymentHistoryEntry[];
}

/** GET and POST /invoices/:id/payments: the history and the invoice's payment status after it. */
export interface InvoicePayments extends PaymentHistory {
  invoiceNumber: string;
  status: InvoiceStatus;
}

/**
 * Oldest first (by date, then by when it was recorded), each with the balance left after it. Credit notes
 * (`credited`) come off the total before any payment.
 */
export function paymentHistory(
  invoiceId: string,
  total: Paise,
  payments: readonly PaymentRecord[],
  credited: Paise = 0,
): PaymentHistory {
  const sorted = [...payments].sort((a, b) =>
    a.date === b.date ? a.recordedAt.localeCompare(b.recordedAt) : a.date < b.date ? -1 : 1,
  );
  let paid = 0;
  const entries = sorted.map((p) => {
    paid += p.amount;
    return { ...p, balanceAfter: Math.max(0, total - credited - paid) };
  });
  return {
    invoiceId,
    total,
    credited,
    amountPaid: paid,
    balanceDue: Math.max(0, total - credited - paid),
    payments: entries,
  };
}

/** Why a payment cannot be recorded, or null when it can. */
export type PaymentProblem =
  { field: 'invoice'; message: string } | { field: 'date'; message: string } | { field: 'amount'; message: string };

/**
 * The rules a payment must meet on top of its shape: only sent invoices take payments, the date lies
 * between the invoice date and today, and the amount is no more than what is still owed (overpayments
 * would need a refund, which InvoiceDesk does not handle).
 */
export function checkPayment(
  invoice: { state: string; issueDate: ISODate; balanceDue: Paise },
  payment: { date: ISODate; amount: Paise },
  today: ISODate,
): PaymentProblem | null {
  if (invoice.state !== 'sent') {
    return {
      field: 'invoice',
      message:
        invoice.state === 'draft'
          ? 'Mark the invoice as sent before recording payments'
          : 'A cancelled invoice cannot take payments',
    };
  }
  if (invoice.balanceDue === 0) return { field: 'invoice', message: 'This invoice is already paid in full' };
  if (payment.date < invoice.issueDate)
    return { field: 'date', message: 'The payment date cannot be before the invoice date' };
  if (payment.date > today) return { field: 'date', message: 'The payment date cannot be in the future' };
  if (payment.amount > invoice.balanceDue) {
    return {
      field: 'amount',
      message: `That is more than the balance due of ${formatINR(invoice.balanceDue)}`,
    };
  }
  return null;
}
