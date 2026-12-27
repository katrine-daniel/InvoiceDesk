import { analyticsQuerySchema, type AnalyticsQuery, type ISODate } from '@invoicedesk/shared';
import { queryString } from './api';

/** Quick periods on the dashboard; `range` uses the from/to dates typed in. */
export const DASHBOARD_PERIODS = ['3m', '6m', '12m', 'fy', 'range'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const PERIOD_LABELS: Record<DashboardPeriod, string> = {
  '3m': 'Last 3 months',
  '6m': 'Last 6 months',
  '12m': 'Last 12 months',
  fy: 'This financial year',
  range: 'Custom range',
};

export type DashboardForm =
  | { ok: true; period: DashboardPeriod; query: AnalyticsQuery; qs: string }
  | { ok: false; period: DashboardPeriod; message: string; values: { from?: string; to?: string } };

const pick = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/** First day of the month `back` months before the month of `today`. */
function monthStart(today: ISODate, back: number): ISODate {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
}

/** The Indian financial year (1 April to 31 March) that `today` falls in, up to today. */
function financialYearStart(today: ISODate): ISODate {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/**
 * Reads the dashboard's search params into an analytics query. Quick periods end today and start on the
 * first of a month (the 12-month view matches the API default); a custom range is checked with the API's rules.
 */
export function parseDashboardForm(
  params: Record<string, string | string[] | undefined>,
  today: ISODate,
): DashboardForm {
  const asked = pick(params.period);
  const period: DashboardPeriod = DASHBOARD_PERIODS.find((p) => p === asked) ?? '12m';
  const raw =
    period === 'range'
      ? { from: pick(params.from), to: pick(params.to) }
      : {
          from:
            period === 'fy'
              ? financialYearStart(today)
              : monthStart(today, period === '3m' ? 2 : period === '6m' ? 5 : 11),
          to: today,
        };
  const parsed = analyticsQuerySchema.safeParse(raw);
  if (!parsed.success) {
    const values = Object.fromEntries(Object.entries(raw).filter((e) => e[1] !== undefined));
    return { ok: false, period, message: parsed.error.issues[0]?.message ?? 'Choose a valid period', values };
  }
  return { ok: true, period, query: parsed.data, qs: queryString({ ...parsed.data }) };
}

const monthFormat = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });

/** "2026-12" -> "Dec 26" */
export function monthLabel(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

/** Bar length as a percentage of the largest value (0 when every value is 0); small non-zero bars stay visible. */
export function barPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.max(2, Math.round((value / max) * 1000) / 10);
}
