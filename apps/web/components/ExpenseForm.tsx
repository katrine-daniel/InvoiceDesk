'use client';

import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { useActionState } from 'react';
import { saveExpenseAction, type ExpenseFormState } from '../app/expenses/actions';
import type { ExpenseFormValues } from '../lib/expenses';
import { inputClass, primaryButton, secondaryButton } from './styles';

export function ExpenseForm({ id, initial, today }: { id?: string; initial: ExpenseFormValues; today: string }) {
  const [state, action, pending] = useActionState<ExpenseFormState, FormData>(saveExpenseAction, {});
  const values = state.values ?? initial;
  const errors = state.errors ?? {};

  const field = (name: keyof ExpenseFormValues) => ({
    id: name,
    name,
    defaultValue: values[name],
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${name}-error` : undefined,
    className: inputClass,
  });
  const error = (name: string) =>
    errors[name] ? (
      <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form action={action} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      {id && <input type="hidden" name="id" value={id} />}
      {state.message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
          {errors._ ? ` ${errors._}` : ''}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="date" className="block text-sm font-medium text-slate-700">
            Paid on
          </label>
          <input {...field('date')} type="date" max={today} />
          {error('date')}
        </div>
        <div>
          <label htmlFor="amount" className="block text-sm font-medium text-slate-700">
            Amount paid (₹, including any tax)
          </label>
          <input {...field('amount')} inputMode="decimal" />
          {error('amount')}
        </div>
        <div>
          <label htmlFor="category" className="block text-sm font-medium text-slate-700">
            Category
          </label>
          <select {...field('category')}>
            <option value="">Choose a category…</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          {error('category')}
        </div>
        <div>
          <label htmlFor="method" className="block text-sm font-medium text-slate-700">
            Paid by
          </label>
          <select {...field('method')}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
          {error('method')}
        </div>
        <div>
          <label htmlFor="payee" className="block text-sm font-medium text-slate-700">
            Paid to (optional)
          </label>
          <input {...field('payee')} maxLength={120} />
          {error('payee')}
        </div>
        <div>
          <label htmlFor="description" className="block text-sm font-medium text-slate-700">
            What for (optional)
          </label>
          <input {...field('description')} maxLength={300} />
          {error('description')}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Purchase invoices with GST you can claim belong under Bills, so the GST report sees them.
      </p>
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Saving…' : id ? 'Save changes' : 'Record expense'}
        </button>
        <Link href="/expenses" className={secondaryButton}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
