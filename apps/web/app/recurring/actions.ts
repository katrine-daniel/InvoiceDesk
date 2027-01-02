'use server';

import type { RecurringInvoiceDetail } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { invoiceFormValues, parseRecurringForm } from '../../lib/forms';
import { callApi, withError } from '../../lib/server';
import type { InvoiceFormState } from '../invoices/actions';

/** Creates a recurring invoice schedule, or saves changes to one when the form carries an `id`. */
export async function saveRecurringAction(_previous: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const id = form.get('id')?.toString();
  const values = invoiceFormValues(form);
  const parsed = parseRecurringForm(values);
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/recurring/${id}/edit` : '/recurring/new';
  const result = id
    ? await callApi<RecurringInvoiceDetail>(here, `/recurring-invoices/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: parsed.data,
      })
    : await callApi<RecurringInvoiceDetail>(here, '/recurring-invoices', { method: 'POST', body: parsed.data });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  redirect(`/recurring/${result.data.id}`);
}

const ACTIONS = {
  pause: { method: 'POST', suffix: '/pause' },
  resume: { method: 'POST', suffix: '/resume' },
  generate: { method: 'POST', suffix: '/generate' },
  delete: { method: 'DELETE', suffix: '' },
} as const;

/** Pause, resume, generate the due drafts or delete, from the buttons on the schedule page. */
export async function recurringAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const action = form.get('action')?.toString() as keyof typeof ACTIONS;
  const page = `/recurring/${encodeURIComponent(id)}`;
  if (!id || !(action in ACTIONS)) redirect(withError(page, 'Unknown action'));
  const { method, suffix } = ACTIONS[action];
  const result = await callApi<{ invoiceIds?: string[] }>(
    page,
    `/recurring-invoices/${encodeURIComponent(id)}${suffix}`,
    { method },
  );
  if (!result.ok) redirect(withError(page, result.message));
  if (action === 'generate') redirect(`${page}?generated=${result.data.invoiceIds?.length ?? 0}`);
  redirect(action === 'delete' ? '/recurring' : page);
}

/** Writes the drafts every active schedule owes by today, from the list page. */
export async function generateDueAction(): Promise<void> {
  const result = await callApi<{ invoiceIds: string[] }>('/recurring', '/recurring-invoices/generate', {
    method: 'POST',
  });
  if (!result.ok) redirect(withError('/recurring', result.message));
  redirect(`/recurring?generated=${result.data.invoiceIds.length}`);
}
