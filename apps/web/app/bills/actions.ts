'use server';

import type { BillDetail } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { billFormValues, parseBillForm, pdfFileProblem, type BillFormValues } from '../../lib/bills';
import { callApi, withError } from '../../lib/server';

export interface UploadBillState {
  message?: string;
  /** Set when the PDF was uploaded before, so the page can link to that bill. */
  existingBillId?: string;
}

/** Sends the chosen PDF to the API, then opens the review page for the new bill. */
export async function uploadBillAction(_previous: UploadBillState, form: FormData): Promise<UploadBillState> {
  const file = form.get('file');
  const problem = pdfFileProblem(file instanceof File ? file : null);
  if (problem || !(file instanceof File)) return { message: problem ?? 'Choose a PDF file to upload.' };

  const body = new FormData();
  body.set('file', file, file.name);
  const result = await callApi<BillDetail>('/bills/upload', '/bills/upload', { method: 'POST', body });
  if (!result.ok) return { message: result.message, existingBillId: result.billId };
  redirect(`/bills/${result.data.id}`);
}

export interface BillFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: BillFormValues;
}

/** Saves the checked details of a bill. */
export async function saveBillAction(_previous: BillFormState, form: FormData): Promise<BillFormState> {
  const id = form.get('id')?.toString() ?? '';
  const values = billFormValues(form);
  const parsed = parseBillForm(values);
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };
  const page = `/bills/${encodeURIComponent(id)}`;
  const result = await callApi<BillDetail>(page, `/bills/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: parsed.data,
  });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  redirect('/bills?saved=1');
}

export async function deleteBillAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const result = await callApi('/bills', `/bills/${encodeURIComponent(id)}`, { method: 'DELETE' });
  redirect(result.ok ? '/bills' : withError(`/bills/${encodeURIComponent(id)}`, result.message));
}
