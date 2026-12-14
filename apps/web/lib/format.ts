import type { InvoiceStatus, ISODate } from '@invoicedesk/shared';

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2026-12-10" -> "10 Dec 2026" */
export function formatDate(date: ISODate): string {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  overdue: 'Overdue',
  due: 'Due',
  partially_paid: 'Part paid',
  paid: 'Paid',
  draft: 'Draft',
  cancelled: 'Cancelled',
};
