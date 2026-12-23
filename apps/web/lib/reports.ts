import { GST_SALES_STATUSES, gstReportQuerySchema, type GstReportQuery, type ISODate } from '@invoicedesk/shared';
import { queryString } from './api';

export const GST_STATUS_LABELS: Record<(typeof GST_SALES_STATUSES)[number], string> = {
  paid: 'Paid',
  partially_paid: 'Part paid',
  due: 'Due',
  overdue: 'Overdue',
};

export type ReportForm =
  { ok: true; query: GstReportQuery; qs: string } | { ok: false; message: string; values: Record<string, string> };

const pick = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/**
 * Reads the report page's search params: a month (this month when nothing is chosen), or a from/to range when
 * `period=range`, and an optional sales status. The result is checked with the same rules the API uses.
 */
export function parseReportForm(params: Record<string, string | string[] | undefined>, today: ISODate): ReportForm {
  const range = pick(params.period) === 'range';
  const raw = {
    month: range ? undefined : (pick(params.month) ?? today.slice(0, 7)),
    from: range ? pick(params.from) : undefined,
    to: range ? pick(params.to) : undefined,
    status: pick(params.status),
  };
  const parsed = gstReportQuerySchema.safeParse(raw);
  if (!parsed.success) {
    const values = Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => e[1] !== undefined));
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Choose a valid period', values };
  }
  return { ok: true, query: parsed.data, qs: queryString({ ...parsed.data }) };
}
