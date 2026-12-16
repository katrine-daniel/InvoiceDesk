'use server';

import type { InvoiceDetail } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { invoiceFormValues, parseInvoiceForm, type InvoiceFormValues } from '../../lib/forms';
import { callApi, withError } from '../../lib/server';

export interface InvoiceFormState {
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so the form keeps it after an error. */
  values?: InvoiceFormValues;
}

/** Creates a draft, or saves changes to one when the form carries an `id`. */
export async function saveInvoiceAction(_previous: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const id = form.get('id')?.toString();
  const values = invoiceFormValues(form);
  const parsed = parseInvoiceForm(values);
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/invoices/${id}/edit` : '/invoices/new';
  const result = id
    ? await callApi<InvoiceDetail>(here, `/invoices/${encodeURIComponent(id)}`, { method: 'PATCH', body: parsed.data })
    : await callApi<InvoiceDetail>(here, '/invoices', { method: 'POST', body: parsed.data });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  redirect(`/invoices/${result.data.id}`);
}

const ACTIONS = {
  send: { method: 'POST', suffix: '/send' },
  cancel: { method: 'POST', suffix: '/cancel' },
  delete: { method: 'DELETE', suffix: '' },
} as const;

/** Send, cancel or delete, from the buttons on the invoice page. */
export async function invoiceAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const action = form.get('action')?.toString() as keyof typeof ACTIONS;
  const page = `/invoices/${encodeURIComponent(id)}`;
  if (!id || !(action in ACTIONS)) redirect(withError(page, 'Unknown action'));
  const { method, suffix } = ACTIONS[action];
  const result = await callApi(page, `/invoices/${encodeURIComponent(id)}${suffix}`, { method });
  if (!result.ok) redirect(withError(page, result.message));
  redirect(action === 'delete' ? '/' : page);
}
