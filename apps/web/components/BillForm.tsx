'use client';

import type { BillField } from '@invoicedesk/shared';
import Link from 'next/link';
import { useActionState } from 'react';
import { saveBillAction, type BillFormState } from '../app/bills/actions';
import { BILL_FIELD_LABELS, BILL_FORM_FIELDS, type BillFormValues } from '../lib/bills';
import { inputClass, primaryButton, secondaryButton } from './styles';

const WIDE = new Set(['vendorName', 'notes']);

/** The review form: what extraction found, ready to correct. Fields the PDF did not give are marked. */
export function BillForm({
  id,
  initial,
  missing,
  saved,
}: {
  id: string;
  initial: BillFormValues;
  missing: BillField[];
  saved: boolean;
}) {
  const [state, action, pending] = useActionState<BillFormState, FormData>(saveBillAction, {});
  const values = state.values ?? initial;
  const errors = state.errors ?? {};
  return (
    <form action={action} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <input type="hidden" name="id" value={id} />
      {state.message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {BILL_FORM_FIELDS.map((name) => {
          const notFound = !saved && (missing as string[]).includes(name) && !values[name];
          const hintId = `${name}-hint`;
          return (
            <div key={name} className={WIDE.has(name) ? 'sm:col-span-2' : undefined}>
              <label htmlFor={name} className="block text-sm font-medium text-slate-700">
                {BILL_FIELD_LABELS[name]}
              </label>
              {name === 'notes' ? (
                <textarea
                  id={name}
                  name={name}
                  rows={2}
                  defaultValue={values[name]}
                  maxLength={500}
                  className={inputClass}
                />
              ) : (
                <input
                  id={name}
                  name={name}
                  type={name === 'billDate' ? 'date' : 'text'}
                  inputMode={['taxable', 'cgst', 'sgst', 'igst', 'total'].includes(name) ? 'decimal' : undefined}
                  defaultValue={values[name]}
                  maxLength={name === 'vendorGstin' ? 15 : name === 'billNumber' ? 40 : 120}
                  aria-invalid={errors[name] ? true : undefined}
                  aria-describedby={errors[name] ? `${name}-error` : notFound ? hintId : undefined}
                  className={`${inputClass} ${notFound ? 'border-amber-400 bg-amber-50' : ''}`}
                />
              )}
              {errors[name] ? (
                <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
                  {errors[name]}
                </p>
              ) : (
                notFound && (
                  <p id={hintId} className="mt-1 text-xs text-amber-800">
                    Not found in the PDF: enter it from the bill.
                  </p>
                )
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-slate-500">
        Use CGST + SGST for a vendor in your state, IGST for one in another state. The total may differ from the taxable
        value plus GST by up to ₹1 of rounding.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>
          {pending ? 'Saving…' : saved ? 'Save changes' : 'Save bill'}
        </button>
        <Link href="/bills" className={secondaryButton}>
          Back to bills
        </Link>
      </div>
    </form>
  );
}
