'use server';

import type { Expense } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { expenseFormValues, parseExpenseForm, type ExpenseFormValues } from '../../lib/expenses';
import { callApi, withError } from '../../lib/server';

export interface ExpenseFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: ExpenseFormValues;
}

/** Records an expense, or saves changes when the form carries an `id`. Back to the list at the expense's month. */
export async function saveExpenseAction(_previous: ExpenseFormState, form: FormData): Promise<ExpenseFormState> {
  const id = form.get('id')?.toString();
  const values = expenseFormValues(form);
  const parsed = parseExpenseForm(values, id ? 'update' : 'create');
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/expenses/${id}/edit` : '/expenses/new';
  const result = id
    ? await callApi<Expense>(here, `/expenses/${encodeURIComponent(id)}`, { method: 'PATCH', body: parsed.data })
    : await callApi<Expense>(here, '/expenses', { method: 'POST', body: parsed.data });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  redirect(`/expenses?month=${result.data.date.slice(0, 7)}`);
}

export async function deleteExpenseAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const back = form.get('back')?.toString() || '/expenses';
  const result = await callApi(back, `/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  redirect(result.ok ? back : withError(back, result.message));
}
