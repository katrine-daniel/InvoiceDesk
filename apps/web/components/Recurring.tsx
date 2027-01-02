import {
  formatINR,
  RECURRING_FREQUENCY_LABELS,
  RECURRING_STATUS_LABELS,
  type RecurringInvoiceView,
  type RecurringStatus,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { formatDate } from '../lib/format';

const STYLES: Record<RecurringStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  paused: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  finished: 'bg-slate-50 text-slate-600 ring-slate-500/20',
};

export function RecurringStatusBadge({ status }: { status: RecurringStatus }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[status]}`}
    >
      {RECURRING_STATUS_LABELS[status]}
    </span>
  );
}

/** The schedule list: customer, how often, next date, status and each invoice's total, linking to the schedule. */
export function RecurringTable({ schedules, empty }: { schedules: RecurringInvoiceView[]; empty: string }) {
  if (schedules.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        {empty}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3">
              Customer
            </th>
            <th scope="col" className="px-4 py-3">
              Repeats
            </th>
            <th scope="col" className="px-4 py-3">
              Next invoice
            </th>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Each invoice
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {schedules.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3">
                <Link href={`/recurring/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                  {r.customerName}
                </Link>
              </td>
              <td className="px-4 py-3 whitespace-nowrap">{RECURRING_FREQUENCY_LABELS[r.frequency]}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                {r.status === 'active' && r.nextDate ? formatDate(r.nextDate) : '—'}
              </td>
              <td className="px-4 py-3">
                <RecurringStatusBadge status={r.status} />
              </td>
              <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(r.totals.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
