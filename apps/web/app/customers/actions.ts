'use server';

import type { CustomerRecord } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { customerFormValues, parseCustomerForm, type CustomerFormValues } from '../../lib/forms';
import { callApi, withError } from '../../lib/server';

export interface CustomerFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: CustomerFormValues;
}

/** Adds a customer, or saves changes when the form carries an `id`. */
export async function saveCustomerAction(_previous: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const id = form.get('id')?.toString();
  const values = customerFormValues(form);
  const parsed = parseCustomerForm(values, id ? 'update' : 'create');
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/customers/${id}/edit` : '/customers/new';
  const result = id
    ? await callApi<CustomerRecord>(here, `/customers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: parsed.data,
      })
    : await callApi<CustomerRecord>(here, '/customers', { method: 'POST', body: parsed.data });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  // Back to where the form was opened from (for example the new-invoice page), or to the list.
  const back = form.get('returnTo')?.toString();
  redirect(back === '/invoices/new' ? `/invoices/new?customerId=${result.data.id}` : '/customers');
}

export async function deleteCustomerAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const result = await callApi('/customers', `/customers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  redirect(result.ok ? '/customers' : withError('/customers', result.message));
}
