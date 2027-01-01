import { formatINR, QUOTATION_STATUS_LABELS, type QuotationStatus, type QuotationView } from '@invoicedesk/shared';
import Link from 'next/link';
import { formatDate } from '../lib/format';

const STYLES: Record<QuotationStatus, string> = {
  draft: 'bg-slate-50 text-slate-600 ring-slate-500/20',
  sent: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  expired: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  accepted: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  declined: 'bg-slate-50 text-slate-400 ring-slate-400/20 line-through',
  converted: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
};

export function QuotationStatusBadge({ status }: { status: QuotationStatus }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[status]}`}
    >
      {QUOTATION_STATUS_LABELS[status]}
    </span>
  );
}

/** The quotation list: number, customer, dates, status and total, each row linking to the quotation. */
export function QuotationTable({ quotations, empty }: { quotations: QuotationView[]; empty: string }) {
  if (quotations.length === 0) {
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
              Quotation
            </th>
            <th scope="col" className="px-4 py-3">
              Customer
            </th>
            <th scope="col" className="px-4 py-3">
              Date
            </th>
            <th scope="col" className="px-4 py-3">
              Valid until
            </th>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Total
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {quotations.map((q) => (
            <tr key={q.id}>
              <td className="px-4 py-3 whitespace-nowrap">
                <Link href={`/quotations/${q.id}`} className="font-medium text-indigo-700 hover:underline">
                  {q.number}
                </Link>
              </td>
              <td className="px-4 py-3">{q.customerName}</td>
              <td className="px-4 py-3 whitespace-nowrap">{formatDate(q.issueDate)}</td>
              <td className="px-4 py-3 whitespace-nowrap">{formatDate(q.validUntil)}</td>
              <td className="px-4 py-3">
                <QuotationStatusBadge status={q.status} />
              </td>
              <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(q.totals.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
