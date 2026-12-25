'use server';

import type { InvoicePayments } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { importQuery, type ImportCounts } from '../../lib/bank';
import { callApi, withError } from '../../lib/server';

/** Uploads a bank statement CSV; lines already imported are skipped by the API. */
export async function importStatementAction(form: FormData): Promise<void> {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) redirect(withError('/bank', 'Choose a CSV file to upload'));
  const body = new FormData();
  body.set('file', file);
  const result = await callApi<{ summary: ImportCounts }>('/bank', '/bank/imports', { method: 'POST', body });
  if (!result.ok) redirect(withError('/bank', result.message));
  redirect(`/bank${importQuery(result.data.summary)}`);
}

/** Confirms that a bank line pays an invoice: only now is the payment recorded. */
export async function confirmMatchAction(form: FormData): Promise<void> {
  const id = String(form.get('transactionId') ?? '');
  const invoiceId = String(form.get('invoiceId') ?? '');
  const result = await callApi<InvoicePayments>('/bank', `/bank/transactions/${encodeURIComponent(id)}/match`, {
    method: 'POST',
    body: { invoiceId },
  });
  if (!result.ok) redirect(withError('/bank', result.message));
  redirect(`/bank?matched=${encodeURIComponent(result.data.invoiceNumber)}`);
}

/** Undoes a match; the payment it recorded is removed. */
export async function undoMatchAction(form: FormData): Promise<void> {
  const id = String(form.get('transactionId') ?? '');
  const result = await callApi<InvoicePayments>('/bank', `/bank/transactions/${encodeURIComponent(id)}/match`, {
    method: 'DELETE',
  });
  if (!result.ok) redirect(withError('/bank', result.message));
  redirect('/bank');
}
