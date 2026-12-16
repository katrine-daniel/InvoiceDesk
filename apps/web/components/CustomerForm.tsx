'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { saveCustomerAction, type CustomerFormState } from '../app/customers/actions';
import type { CustomerFormValues } from '../lib/forms';
import { inputClass, primaryButton, secondaryButton } from './styles';

const FIELDS: { name: keyof CustomerFormValues; label: string; hint?: string; type?: string; wide?: boolean }[] = [
  { name: 'name', label: 'Name', wide: true },
  { name: 'stateCode', label: 'State code', hint: 'Two digits, e.g. 27 for Maharashtra' },
  { name: 'gstin', label: 'GSTIN (optional)' },
  { name: 'email', label: 'Email (optional)', type: 'email' },
  { name: 'phone', label: 'Phone (optional)', type: 'tel' },
  { name: 'address', label: 'Address (optional)', wide: true },
];

export function CustomerForm({
  id,
  initial,
  returnTo,
}: {
  id?: string;
  initial: CustomerFormValues;
  returnTo?: string;
}) {
  const [state, action, pending] = useActionState<CustomerFormState, FormData>(saveCustomerAction, {});
  const values = state.values ?? initial;
  const errors = state.errors ?? {};
  return (
    <form action={action} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      {id && <input type="hidden" name="id" value={id} />}
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      {state.message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(({ name, label, hint, type, wide }) => (
          <div key={name} className={wide ? 'sm:col-span-2' : undefined}>
            <label htmlFor={name} className="block text-sm font-medium text-slate-700">
              {label}
            </label>
            <input
              id={name}
              name={name}
              type={type ?? 'text'}
              defaultValue={values[name]}
              maxLength={name === 'stateCode' ? 2 : name === 'gstin' ? 15 : undefined}
              aria-invalid={errors[name] ? true : undefined}
              aria-describedby={errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined}
              className={inputClass}
            />
            {errors[name] ? (
              <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
                {errors[name]}
              </p>
            ) : (
              hint && (
                <p id={`${name}-hint`} className="mt-1 text-xs text-slate-500">
                  {hint}
                </p>
              )
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Saving…' : id ? 'Save changes' : 'Add customer'}
        </button>
        <Link href={returnTo ?? '/customers'} className={secondaryButton}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
