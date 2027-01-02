'use client';

import {
  GST_RATES,
  PRODUCT_CODE_LABELS,
  PRODUCT_KIND_LABELS,
  PRODUCT_KINDS,
  type ProductKind,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { saveProductAction, type ProductFormState } from '../app/products/actions';
import type { ProductFormValues } from '../lib/products';
import { inputClass, primaryButton, secondaryButton } from './styles';

export function ProductForm({ id, initial }: { id?: string; initial: ProductFormValues }) {
  const [state, action, pending] = useActionState<ProductFormState, FormData>(saveProductAction, {});
  const values = state.values ?? initial;
  const errors = state.errors ?? {};
  const [kind, setKind] = useState<ProductKind>(values.kind === 'service' ? 'service' : 'goods');

  const field = (name: string, hint?: string) => ({
    id: name,
    name,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined,
    className: inputClass,
  });
  const note = (name: string, hint?: string) =>
    errors[name] ? (
      <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
        {errors[name]}
      </p>
    ) : (
      hint && (
        <p id={`${name}-hint`} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )
    );
  const codeHint = kind === 'goods' ? '4, 6 or 8 digits, e.g. 6109' : '6 digits starting with 99, e.g. 998821';

  return (
    <form action={action} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      {id && <input type="hidden" name="id" value={id} />}
      {state.message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="name" className="block text-sm font-medium text-slate-700">
            Name
          </label>
          <input {...field('name')} defaultValue={values.name} />
          {note('name')}
        </div>
        <fieldset>
          <legend className="block text-sm font-medium text-slate-700">Kind</legend>
          <div className="mt-2 flex gap-4">
            {PRODUCT_KINDS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                {PRODUCT_KIND_LABELS[k]}
              </label>
            ))}
          </div>
          {note('kind')}
        </fieldset>
        <div>
          <label htmlFor="code" className="block text-sm font-medium text-slate-700">
            {PRODUCT_CODE_LABELS[kind]} (optional)
          </label>
          <input {...field('code', codeHint)} defaultValue={values.code} inputMode="numeric" maxLength={8} />
          {note('code', codeHint)}
        </div>
        <div>
          <label htmlFor="unitPrice" className="block text-sm font-medium text-slate-700">
            Price per unit (₹, before GST)
          </label>
          <input {...field('unitPrice')} defaultValue={values.unitPrice} inputMode="decimal" />
          {note('unitPrice')}
        </div>
        <div>
          <label htmlFor="gstRate" className="block text-sm font-medium text-slate-700">
            GST rate
          </label>
          <select {...field('gstRate')} defaultValue={values.gstRate}>
            {GST_RATES.map((rate) => (
              <option key={rate} value={rate}>
                {rate}%
              </option>
            ))}
          </select>
          {note('gstRate')}
        </div>
        <div>
          <label htmlFor="unit" className="block text-sm font-medium text-slate-700">
            Unit (optional)
          </label>
          <input {...field('unit', 'For example pcs, kg or hour')} defaultValue={values.unit} maxLength={20} />
          {note('unit', 'For example pcs, kg or hour')}
        </div>
      </div>
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Saving…' : id ? 'Save changes' : 'Add product'}
        </button>
        <Link href="/products" className={secondaryButton}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
