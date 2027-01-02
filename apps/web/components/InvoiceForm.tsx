'use client';

import {
  formatINR,
  GST_RATES,
  previewTotals,
  rupeesToPaise,
  supplyTypeFor,
  type CustomerRecord,
  type GstRate,
  type InvoiceItem,
  type Product,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { saveInvoiceAction, type InvoiceFormState } from '../app/invoices/actions';
import { saveQuotationAction } from '../app/quotations/actions';
import { saveRecurringAction } from '../app/recurring/actions';
import { EMPTY_ITEM, type InvoiceFormValues, type ItemRow } from '../lib/forms';
import { addProductRow } from '../lib/products';
import { ScheduleFields } from './ScheduleFields';
import { dangerButton, inputClass, primaryButton, secondaryButton } from './styles';

/** A typed row as an item for the live totals; half-typed rows are left out of the preview. */
function previewItem(row: ItemRow): Partial<InvoiceItem> {
  const paise = (value: string, empty?: number) => {
    if (value.trim() === '') return empty;
    try {
      return rupeesToPaise(value);
    } catch {
      return undefined;
    }
  };
  return {
    description: row.description,
    quantity: Number(row.quantity),
    unitPrice: paise(row.unitPrice),
    gstRate: Number(row.gstRate) as GstRate,
    discount: paise(row.discount, 0),
  };
}

/** Labels and links that differ between an invoice and a quotation; the items and totals are the same. */
const KINDS = {
  invoice: { date: 'Invoice date', end: 'Due date', list: '/', base: '/invoices', save: saveInvoiceAction },
  quotation: {
    date: 'Quotation date',
    end: 'Valid until',
    list: '/quotations',
    base: '/quotations',
    save: saveQuotationAction,
  },
  recurring: { date: '', end: '', list: '/recurring', base: '/recurring', save: saveRecurringAction },
} as const;

export function InvoiceForm({
  id,
  initial,
  customers,
  businessStateCode,
  products = [],
  kind = 'invoice',
}: {
  /** Set when editing a draft. */
  id?: string;
  initial: InvoiceFormValues;
  customers: CustomerRecord[];
  businessStateCode: string;
  /** The catalogue to pick items from; the picker is hidden when it is empty. */
  products?: Product[];
  /**
   * A quotation uses the same form: `dueDate` is then the date it is valid until. A recurring invoice has a
   * schedule instead of the two dates.
   */
  kind?: keyof typeof KINDS;
}) {
  const labels = KINDS[kind];
  const [state, action, pending] = useActionState<InvoiceFormState, FormData>(labels.save, {});
  const values = state.values ?? initial;
  const [customerId, setCustomerId] = useState(values.customerId);
  const [rows, setRows] = useState<ItemRow[]>(values.items.length > 0 ? values.items : [EMPTY_ITEM]);
  const errors = state.errors ?? {};

  const customer = customers.find((c) => c.id === customerId);
  const supplyType = supplyTypeFor(businessStateCode, customer?.stateCode ?? businessStateCode);
  const totals = previewTotals(rows.map(previewItem), supplyType);
  const update = (index: number, patch: Partial<ItemRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const field = (name: string) => ({
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${name}-error` : undefined,
  });
  const error = (name: string) =>
    errors[name] ? (
      <p id={`${name}-error`} className="mt-1 text-xs text-red-700">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form action={action} noValidate className="space-y-6">
      {id && <input type="hidden" name="id" value={id} />}
      {state.message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
          {errors._ ? ` ${errors._}` : ''}
        </p>
      )}

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label htmlFor="customerId" className="block text-sm font-medium text-slate-700">
            Customer
          </label>
          <div className="flex gap-2">
            <select
              id="customerId"
              name="customerId"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className={inputClass}
              {...field('customerId')}
            >
              <option value="">Choose a customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.stateCode})
                </option>
              ))}
            </select>
            <Link
              href={`/customers/new?returnTo=${labels.base}/new`}
              className={`${secondaryButton} mt-1 whitespace-nowrap`}
            >
              New customer
            </Link>
          </div>
          {error('customerId')}
          {customer && (
            <p className="mt-1 text-xs text-slate-500">
              {supplyType === 'intra_state' ? 'Same state as your business: CGST + SGST.' : 'Another state: IGST.'}
            </p>
          )}
        </div>
        {kind === 'recurring' ? (
          <ScheduleFields
            initial={values.schedule ?? { frequency: 'monthly', startDate: '', endDate: '', dueInDays: '15' }}
            field={field}
            error={error}
          />
        ) : (
          <>
            <div>
              <label htmlFor="issueDate" className="block text-sm font-medium text-slate-700">
                {labels.date}
              </label>
              <input
                id="issueDate"
                name="issueDate"
                type="date"
                defaultValue={values.issueDate}
                className={inputClass}
                {...field('issueDate')}
              />
              {error('issueDate')}
            </div>
            <div>
              <label htmlFor="dueDate" className="block text-sm font-medium text-slate-700">
                {labels.end}
              </label>
              <input
                id="dueDate"
                name="dueDate"
                type="date"
                defaultValue={values.dueDate}
                className={inputClass}
                {...field('dueDate')}
              />
              {error('dueDate')}
            </div>
          </>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-1 text-lg font-semibold">Items</h2>
        <p className="mb-4 text-xs text-slate-500">Prices and discounts in rupees, before GST.</p>
        {error('items')}
        <div className="space-y-4">
          {rows.map((row, i) => (
            <fieldset key={i} className="grid gap-3 border-b border-slate-100 pb-4 sm:grid-cols-12">
              <legend className="sr-only">Item {i + 1}</legend>
              <div className="sm:col-span-3">
                <label htmlFor={`description-${i}`} className="block text-xs font-medium text-slate-600">
                  Description
                </label>
                <input
                  id={`description-${i}`}
                  name="item.description"
                  value={row.description}
                  onChange={(e) => update(i, { description: e.target.value })}
                  className={inputClass}
                  {...field(`items.${i}.description`)}
                />
                {error(`items.${i}.description`)}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`quantity-${i}`} className="block text-xs font-medium text-slate-600">
                  Quantity
                </label>
                <input
                  id={`quantity-${i}`}
                  name="item.quantity"
                  inputMode="decimal"
                  value={row.quantity}
                  onChange={(e) => update(i, { quantity: e.target.value })}
                  className={inputClass}
                  {...field(`items.${i}.quantity`)}
                />
                {error(`items.${i}.quantity`)}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`unitPrice-${i}`} className="block text-xs font-medium text-slate-600">
                  Unit price (₹)
                </label>
                <input
                  id={`unitPrice-${i}`}
                  name="item.unitPrice"
                  inputMode="decimal"
                  value={row.unitPrice}
                  onChange={(e) => update(i, { unitPrice: e.target.value })}
                  className={inputClass}
                  {...field(`items.${i}.unitPrice`)}
                />
                {error(`items.${i}.unitPrice`)}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`gstRate-${i}`} className="block text-xs font-medium text-slate-600">
                  GST
                </label>
                <select
                  id={`gstRate-${i}`}
                  name="item.gstRate"
                  value={row.gstRate}
                  onChange={(e) => update(i, { gstRate: e.target.value })}
                  className={inputClass}
                >
                  {GST_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}%
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`discount-${i}`} className="block text-xs font-medium text-slate-600">
                  Discount (₹)
                </label>
                <input
                  id={`discount-${i}`}
                  name="item.discount"
                  inputMode="decimal"
                  value={row.discount}
                  onChange={(e) => update(i, { discount: e.target.value })}
                  className={inputClass}
                  {...field(`items.${i}.discount`)}
                />
                {error(`items.${i}.discount`)}
              </div>
              <div className="flex items-end sm:col-span-1">
                <button
                  type="button"
                  onClick={() => setRows((current) => current.filter((_, j) => j !== i))}
                  disabled={rows.length === 1}
                  className={`${dangerButton} w-full disabled:opacity-40`}
                  aria-label={`Remove item ${i + 1}`}
                >
                  ✕
                </button>
              </div>
            </fieldset>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <button
            type="button"
            onClick={() => setRows((current) => [...current, EMPTY_ITEM])}
            className={secondaryButton}
          >
            Add item
          </button>
          {products.length > 0 && (
            <div>
              <label htmlFor="catalogue" className="block text-xs font-medium text-slate-600">
                Add from catalogue
              </label>
              <select
                id="catalogue"
                value=""
                onChange={(e) => {
                  const product = products.find((p) => p.id === e.target.value);
                  if (product) setRows((current) => addProductRow(current, product));
                }}
                className={inputClass}
              >
                <option value="">Choose a product or service…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatINR(p.unitPrice)} + {p.gstRate}%{p.code ? ` · ${p.code}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <div>
          <label htmlFor="notes" className="block text-sm font-medium text-slate-700">
            Notes (optional)
          </label>
          <textarea
            id="notes"
            name="notes"
            rows={4}
            defaultValue={values.notes}
            className={inputClass}
            {...field('notes')}
          />
          {error('notes')}
        </div>
        <dl className="space-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm" aria-live="polite">
          <Row label="Subtotal" value={totals.subtotal} />
          {totals.discount > 0 && <Row label="Discount" value={-totals.discount} />}
          <Row label="Taxable value" value={totals.taxable} />
          {supplyType === 'intra_state' ? (
            <>
              <Row label="CGST" value={totals.cgst} />
              <Row label="SGST" value={totals.sgst} />
            </>
          ) : (
            <Row label="IGST" value={totals.igst} />
          )}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatINR(totals.total)}</dd>
          </div>
        </dl>
      </section>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Saving…' : id ? 'Save changes' : kind === 'recurring' ? 'Save schedule' : 'Save draft'}
        </button>
        <Link href={id ? `${labels.base}/${id}` : labels.list} className={secondaryButton}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-slate-600">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value < 0 ? `− ${formatINR(-value)}` : formatINR(value)}</dd>
    </div>
  );
}
