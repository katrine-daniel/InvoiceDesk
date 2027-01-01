import {
  createCreditNoteSchema,
  fieldErrors,
  rupeesToPaise,
  type CreateCreditNoteInput,
  type GstRate,
  type ISODate,
} from '@invoicedesk/shared';
import type { Parsed } from './forms';

/**
 * The credit note form on the invoice page: one line (a taxable amount in rupees at one of the invoice's GST
 * rates) and a reason. The API takes up to 20 lines; one covers the usual return or price correction.
 */
export interface CreditNoteFormValues {
  date: string;
  reason: string;
  description: string;
  amount: string;
  gstRate: string;
}

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export function creditNoteFormValues(form: FormData): CreditNoteFormValues {
  return {
    date: text(form, 'date'),
    reason: text(form, 'reason'),
    description: text(form, 'description'),
    amount: text(form, 'amount'),
    gstRate: text(form, 'gstRate'),
  };
}

/** Rupees to paise and the shared credit note shape, before anything is sent to the API. */
export function parseCreditNoteForm(values: CreditNoteFormValues): Parsed<CreateCreditNoteInput> {
  const errors: Record<string, string> = {};
  let amount: number | undefined;
  try {
    amount = values.amount.trim() === '' ? undefined : rupeesToPaise(values.amount);
  } catch {
    errors.amount = 'Enter the amount before GST in rupees, like 1,250.50';
  }
  const result = createCreditNoteSchema.safeParse({
    date: values.date,
    reason: values.reason,
    items: [
      {
        description: values.description.trim() === '' ? values.reason : values.description,
        amount,
        gstRate: values.gstRate === '' ? undefined : Number(values.gstRate),
      },
    ],
  });
  if (!result.success) {
    // The form has one line, so its fields are named without the items.0 prefix.
    const found = Object.fromEntries(
      Object.entries(fieldErrors(result.error)).map(([key, message]) => [key.replace(/^items\.0\./, ''), message]),
    );
    return { ok: false, errors: { ...found, ...errors } };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: result.data };
}

/** The GST rates on an invoice, lowest first: the only rates a credit note may use. */
export function invoiceRates(items: readonly { gstRate: GstRate }[]): GstRate[] {
  return [...new Set(items.map((item) => item.gstRate))].sort((a, b) => a - b);
}

/** The form starts at today, with the highest rate on the invoice picked. */
export function defaultCreditNoteValues(today: ISODate, rates: readonly GstRate[]): CreditNoteFormValues {
  return { date: today, reason: '', description: '', amount: '', gstRate: String(rates.at(-1) ?? '') };
}
