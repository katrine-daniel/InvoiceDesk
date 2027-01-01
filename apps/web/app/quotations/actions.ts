'use server';

import type { QuotationDetail } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { invoiceFormValues, parseQuotationForm } from '../../lib/forms';
import { callApi, withError } from '../../lib/server';
import type { InvoiceFormState } from '../invoices/actions';

/** Creates a draft quotation, or saves changes to one when the form carries an `id`. */
export async function saveQuotationAction(_previous: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const id = form.get('id')?.toString();
  const values = invoiceFormValues(form);
  const parsed = parseQuotationForm(values);
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/quotations/${id}/edit` : '/quotations/new';
  const result = id
    ? await callApi<QuotationDetail>(here, `/quotations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: parsed.data,
      })
    : await callApi<QuotationDetail>(here, '/quotations', { method: 'POST', body: parsed.data });
  if (!result.ok) {
    const errors = result.errors ? { ...result.errors } : undefined;
    if (errors?.validUntil) {
      errors.dueDate = errors.validUntil;
      delete errors.validUntil;
    }
    return { message: result.message, errors, values };
  }
  redirect(`/quotations/${result.data.id}`);
}

const ACTIONS = {
  send: { method: 'POST', suffix: '/send' },
  accept: { method: 'POST', suffix: '/accept' },
  decline: { method: 'POST', suffix: '/decline' },
  convert: { method: 'POST', suffix: '/convert' },
  delete: { method: 'DELETE', suffix: '' },
} as const;

/** Send, accept, decline, convert or delete, from the buttons on the quotation page. */
export async function quotationAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const action = form.get('action')?.toString() as keyof typeof ACTIONS;
  const page = `/quotations/${encodeURIComponent(id)}`;
  if (!id || !(action in ACTIONS)) redirect(withError(page, 'Unknown action'));
  const { method, suffix } = ACTIONS[action];
  const result = await callApi<{ invoiceId?: string }>(page, `/quotations/${encodeURIComponent(id)}${suffix}`, {
    method,
  });
  if (!result.ok) redirect(withError(page, result.message));
  if (action === 'convert' && result.data.invoiceId) redirect(`/invoices/${encodeURIComponent(result.data.invoiceId)}`);
  redirect(action === 'delete' ? '/quotations' : page);
}
