import type { InvoiceStatus } from '@invoicedesk/shared';
import { STATUS_LABELS } from '../lib/format';

const STYLES: Record<InvoiceStatus, string> = {
  overdue: 'bg-red-50 text-red-700 ring-red-600/20',
  due: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  partially_paid: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  draft: 'bg-slate-50 text-slate-600 ring-slate-500/20',
  cancelled: 'bg-slate-50 text-slate-400 ring-slate-400/20 line-through',
};

export function StatusBadge({ status, daysOverdue }: { status: InvoiceStatus; daysOverdue?: number }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
      {status === 'overdue' && daysOverdue ? ` · ${daysOverdue}d` : null}
    </span>
  );
}
