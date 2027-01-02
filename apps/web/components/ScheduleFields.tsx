'use client';

import {
  isValidISODate,
  nextOccurrence,
  RECURRING_FREQUENCIES,
  RECURRING_FREQUENCY_LABELS,
  upcomingInvoices,
  type RecurringFrequency,
} from '@invoicedesk/shared';
import { useState, type ReactNode } from 'react';
import type { ScheduleValues } from '../lib/forms';
import { formatDate } from '../lib/format';
import { inputClass } from './styles';

/** How many coming invoices the form previews. */
const PREVIEW = 3;

/**
 * The next invoices a schedule as typed would write, or an empty list while the dates are incomplete. Dates that
 * already have an invoice are not known here, so an edited schedule previews from its start.
 */
export function schedulePreview(values: ScheduleValues, count = PREVIEW) {
  const frequency = values.frequency as RecurringFrequency;
  const dueInDays = Number(values.dueInDays);
  if (!RECURRING_FREQUENCIES.includes(frequency) || !isValidISODate(values.startDate)) return [];
  if (values.endDate !== '' && (!isValidISODate(values.endDate) || values.endDate < values.startDate)) return [];
  if (!Number.isInteger(dueInDays) || dueInDays < 0) return [];
  const schedule = { frequency, startDate: values.startDate, endDate: values.endDate || null };
  return upcomingInvoices({ ...schedule, nextDate: nextOccurrence(schedule, null), dueInDays }, count);
}

/** How often, from when, until when and the days to pay, with a preview of the first invoices. */
export function ScheduleFields({
  initial,
  field,
  error,
}: {
  initial: ScheduleValues;
  field: (name: string) => Record<string, unknown>;
  error: (name: string) => ReactNode;
}) {
  const [values, setValues] = useState(initial);
  const set = (name: keyof ScheduleValues) => (e: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [name]: e.target.value }));
  const preview = schedulePreview(values);

  return (
    <>
      <div>
        <label htmlFor="frequency" className="block text-sm font-medium text-slate-700">
          Repeats
        </label>
        <select
          id="frequency"
          name="frequency"
          value={values.frequency}
          onChange={set('frequency')}
          className={inputClass}
          {...field('frequency')}
        >
          {RECURRING_FREQUENCIES.map((f) => (
            <option key={f} value={f}>
              {RECURRING_FREQUENCY_LABELS[f]}
            </option>
          ))}
        </select>
        {error('frequency')}
      </div>
      <div>
        <label htmlFor="startDate" className="block text-sm font-medium text-slate-700">
          First invoice on
        </label>
        <input
          id="startDate"
          name="startDate"
          type="date"
          value={values.startDate}
          onChange={set('startDate')}
          className={inputClass}
          {...field('startDate')}
        />
        {error('startDate')}
      </div>
      <div>
        <label htmlFor="endDate" className="block text-sm font-medium text-slate-700">
          Last date (optional)
        </label>
        <input
          id="endDate"
          name="endDate"
          type="date"
          value={values.endDate}
          onChange={set('endDate')}
          className={inputClass}
          {...field('endDate')}
        />
        {error('endDate')}
      </div>
      <div>
        <label htmlFor="dueInDays" className="block text-sm font-medium text-slate-700">
          Days to pay
        </label>
        <input
          id="dueInDays"
          name="dueInDays"
          inputMode="numeric"
          value={values.dueInDays}
          onChange={set('dueInDays')}
          className={inputClass}
          {...field('dueInDays')}
        />
        {error('dueInDays')}
      </div>
      <div className="sm:col-span-2" aria-live="polite">
        <p className="text-sm font-medium text-slate-700">First invoices</p>
        {preview.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">Enter the schedule to see its dates.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
            {preview.map((p) => (
              <li key={p.issueDate}>
                {formatDate(p.issueDate)} · due {formatDate(p.dueDate)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
