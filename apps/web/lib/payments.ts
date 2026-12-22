import {
  fieldErrors,
  formatINR,
  recordPaymentSchema,
  rupeesToPaise,
  type ISODate,
  type Paise,
  type RecordPaymentInput,
} from '@invoicedesk/shared';
import type { Parsed } from './forms';

/** The payment form as typed: plain text, rupees not paise. */
export interface PaymentFormValues {
  date: string;
  amount: string;
  method: string;
  reference: string;
  notes: string;
}

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export function paymentFormValues(form: FormData): PaymentFormValues {
  return {
    date: text(form, 'date'),
    amount: text(form, 'amount'),
    method: text(form, 'method'),
    reference: text(form, 'reference'),
    notes: text(form, 'notes'),
  };
}

/** Rupees to paise and the shared payment rules, before anything is sent to the API. */
export function parsePaymentForm(values: PaymentFormValues): Parsed<RecordPaymentInput> {
  let amount: number | undefined;
  const errors: Record<string, string> = {};
  try {
    amount = values.amount.trim() === '' ? undefined : rupeesToPaise(values.amount);
  } catch {
    errors.amount = 'Enter an amount in rupees, like 1,250.50';
  }
  const result = recordPaymentSchema.safeParse({
    date: values.date,
    amount,
    method: values.method,
    reference: values.reference,
    notes: values.notes,
  });
  if (!result.success) return { ok: false, errors: { ...fieldErrors(result.error), ...errors } };
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: result.data };
}

/** Joins field errors into one line for a notice after a redirect. */
export function errorSummary(errors: Record<string, string>): string {
  return Object.values(errors).join(' · ');
}

/** "₹1,180.00" without the symbol, for prefilling the amount field with the balance. */
export function rupeesInput(amount: Paise): string {
  return formatINR(amount).replace('₹', '');
}

/** The payment form starts at today and the full balance. */
export function defaultPaymentValues(today: ISODate, balanceDue: Paise): PaymentFormValues {
  return { date: today, amount: rupeesInput(balanceDue), method: 'upi', reference: '', notes: '' };
}
