import { z } from 'zod';
import { addDays, addMonths, daysBetween, isValidISODate } from './dates';
import { invoiceTotals } from './gst';
import {
  invoiceItemInputSchema,
  MAX_INVOICE_ITEMS,
  paginate,
  type CustomerRecord,
  type InvoiceItemView,
  type Page,
} from './invoicing';
import type { InvoiceItem, InvoiceState, ISODate, SupplyType, TaxBreakdown } from './types';

/**
 * Recurring invoices: a schedule that writes the same draft invoice for a customer every week, month, quarter or
 * year. Each date of the schedule becomes at most one draft invoice, dated that day and due `dueInDays` later.
 * Dates are always counted from the start date, so a schedule started on 31 January runs on 28 February and
 * 31 March, not 28 March.
 */

export const RECURRING_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Every week',
  monthly: 'Every month',
  quarterly: 'Every quarter',
  yearly: 'Every year',
};

/** Months between two dates of a schedule; weekly schedules step in days instead. */
const MONTHS_PER_STEP: Record<Exclude<RecurringFrequency, 'weekly'>, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/** When a schedule runs. */
export interface RecurringSchedule {
  frequency: RecurringFrequency;
  startDate: ISODate;
  /** The last day an invoice may be dated, or null to run until stopped. */
  endDate: ISODate | null;
}

/** The schedule's date number `index` (0 is the start date), ignoring the end date. */
export function occurrenceDate(schedule: Pick<RecurringSchedule, 'frequency' | 'startDate'>, index: number): ISODate {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError(`Not a valid occurrence: ${index}`);
  if (schedule.frequency === 'weekly') return addDays(schedule.startDate, index * 7);
  return addMonths(schedule.startDate, index * MONTHS_PER_STEP[schedule.frequency]);
}

/**
 * The first date of the schedule after `after` (the start date when `after` is null or earlier), or null when
 * that date is past the end date.
 */
export function nextOccurrence(schedule: RecurringSchedule, after: ISODate | null): ISODate | null {
  let index = 0;
  if (after !== null && after >= schedule.startDate) {
    // Jump close to the answer, then step forward: at most a couple of steps whatever the gap.
    if (schedule.frequency === 'weekly') {
      index = Math.floor(daysBetween(schedule.startDate, after) / 7);
    } else {
      const [sy, sm] = schedule.startDate.split('-').map(Number) as [number, number];
      const [ay, am] = after.split('-').map(Number) as [number, number];
      index = Math.max(0, Math.floor(((ay - sy) * 12 + (am - sm)) / MONTHS_PER_STEP[schedule.frequency]) - 1);
    }
    while (occurrenceDate(schedule, index) <= after) index += 1;
  }
  const date = occurrenceDate(schedule, index);
  return schedule.endDate !== null && date > schedule.endDate ? null : date;
}

/** At most this many drafts are written for one schedule in one run; the rest follow in the next run. */
export const MAX_OCCURRENCES_PER_RUN = 12;

/** The dates from `nextDate` up to and including `today` that still need a draft, oldest first. */
export function dueOccurrences(
  schedule: RecurringSchedule,
  nextDate: ISODate | null,
  today: ISODate,
  limit = MAX_OCCURRENCES_PER_RUN,
): ISODate[] {
  const dates: ISODate[] = [];
  let date = nextDate;
  while (date !== null && date <= today && dates.length < limit) {
    dates.push(date);
    date = nextOccurrence(schedule, date);
  }
  return dates;
}

/** The next `count` dates from `nextDate` on, for a preview. */
export function upcomingOccurrences(schedule: RecurringSchedule, nextDate: ISODate | null, count: number): ISODate[] {
  const dates: ISODate[] = [];
  let date = nextDate;
  while (date !== null && dates.length < count) {
    dates.push(date);
    date = nextOccurrence(schedule, date);
  }
  return dates;
}

export type RecurringStatus = 'active' | 'paused' | 'finished';
export const RECURRING_STATUSES: readonly RecurringStatus[] = ['active', 'paused', 'finished'];
export const RECURRING_STATUS_LABELS: Record<RecurringStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  finished: 'Finished',
};

/** Finished once no date is left before the end date; otherwise paused or active. */
export function recurringStatus(recurring: { paused: boolean; nextDate: ISODate | null }): RecurringStatus {
  if (recurring.nextDate === null) return 'finished';
  return recurring.paused ? 'paused' : 'active';
}

export type RecurringAction = 'pause' | 'resume' | 'generate';

/** Why an action is not allowed now, or null when it is. Editing is always allowed. */
export function recurringActionProblem(
  recurring: { paused: boolean; nextDate: ISODate | null },
  action: RecurringAction,
): string | null {
  const status = recurringStatus(recurring);
  if (status === 'finished') return 'This schedule has ended; change its end date to run it again';
  if (action === 'pause' && status === 'paused') return 'This schedule is already paused';
  if (action === 'resume' && status === 'active') return 'This schedule is not paused';
  if (action === 'generate' && status === 'paused') return 'Resume the schedule to generate invoices';
  return null;
}

/** New schedules give their invoices this many days to pay unless told otherwise. */
export const DEFAULT_RECURRING_DUE_DAYS = 15;
export const MAX_RECURRING_DUE_DAYS = 365;

// ---------------------------------------------------------------------------------------------------------
// Requests

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const isoDate = (message: string) => z.string().refine(isValidISODate, { message });

const recurringFields = {
  customerId: z.string().trim().min(1, 'Choose a customer').max(64),
  frequency: z.enum(RECURRING_FREQUENCIES, { message: 'Choose how often to invoice' }),
  startDate: isoDate('Enter the date of the first invoice'),
  endDate: z.preprocess(emptyToNull, isoDate('Enter the last date, or leave it empty').nullable().optional()),
  dueInDays: z
    .number({ message: 'Enter the number of days to pay' })
    .int('Use whole days')
    .min(0, 'Days to pay cannot be negative')
    .max(MAX_RECURRING_DUE_DAYS, `Use at most ${MAX_RECURRING_DUE_DAYS} days`),
  notes: z.preprocess(emptyToUndefined, z.string().trim().max(1000).nullable().optional()),
  items: z
    .array(invoiceItemInputSchema)
    .min(1, 'Add at least one item')
    .max(MAX_INVOICE_ITEMS, `Use at most ${MAX_INVOICE_ITEMS} items`),
};

const endAfterStart = (v: { startDate?: string; endDate?: string | null }) =>
  !v.startDate || !v.endDate || !isValidISODate(v.startDate) || !isValidISODate(v.endDate) || v.endDate >= v.startDate;
const endAfterStartMessage = { message: 'The schedule cannot end before it starts', path: ['endDate'] };

/** POST /recurring-invoices. The place of supply and the next date are worked out by the API. */
export const createRecurringSchema = z
  .object({ ...recurringFields, dueInDays: recurringFields.dueInDays.default(DEFAULT_RECURRING_DUE_DAYS) })
  .strict()
  .refine(endAfterStart, endAfterStartMessage);
export type CreateRecurringInput = z.infer<typeof createRecurringSchema>;

/** PATCH /recurring-invoices/:id: any of the fields; `items` replaces every item, `endDate: null` removes it. */
export const updateRecurringSchema = z
  .object(recurringFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .refine(endAfterStart, endAfterStartMessage);
export type UpdateRecurringInput = z.infer<typeof updateRecurringSchema>;

/** GET /recurring-invoices: status, search by customer, and pages. */
export const listRecurringQuerySchema = z.object({
  status: z.preprocess(
    emptyToUndefined,
    z.enum(RECURRING_STATUSES as [RecurringStatus, ...RecurringStatus[]]).optional(),
  ),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
});
export type ListRecurringQuery = z.infer<typeof listRecurringQuerySchema>;

// ---------------------------------------------------------------------------------------------------------
// Schedules and views

/** A recurring invoice in the shape the rules need. */
export interface RecurringInvoice extends RecurringSchedule {
  id: string;
  customerId: string;
  customerName: string;
  dueInDays: number;
  supplyType: SupplyType;
  paused: boolean;
  /** The next date a draft is due for, or null once the schedule has ended. */
  nextDate: ISODate | null;
  /** The date of the latest draft written, or null before the first. */
  lastDate: ISODate | null;
  items: InvoiceItem[];
}

/** A schedule in a list. */
export interface RecurringInvoiceView {
  id: string;
  customerId: string;
  customerName: string;
  frequency: RecurringFrequency;
  startDate: ISODate;
  endDate: ISODate | null;
  dueInDays: number;
  status: RecurringStatus;
  nextDate: ISODate | null;
  lastDate: ISODate | null;
  /** The totals of each invoice it writes. */
  totals: TaxBreakdown;
}

/** An invoice a schedule wrote. */
export interface RecurringInvoiceRun {
  id: string;
  number: string;
  issueDate: ISODate;
  state: InvoiceState;
}

/** GET /recurring-invoices/:id. */
export interface RecurringInvoiceDetail extends RecurringInvoiceView {
  customer: CustomerRecord;
  supplyType: SupplyType;
  notes: string | null;
  items: InvoiceItemView[];
  /** The next invoices it will write (up to six), with their due dates. */
  upcoming: { issueDate: ISODate; dueDate: ISODate }[];
  /** The invoices it wrote, newest first. */
  invoices: RecurringInvoiceRun[];
}

/** How many coming invoices a schedule's page shows. */
export const RECURRING_PREVIEW_COUNT = 6;

export function recurringView(recurring: RecurringInvoice): RecurringInvoiceView {
  return {
    id: recurring.id,
    customerId: recurring.customerId,
    customerName: recurring.customerName,
    frequency: recurring.frequency,
    startDate: recurring.startDate,
    endDate: recurring.endDate,
    dueInDays: recurring.dueInDays,
    status: recurringStatus(recurring),
    nextDate: recurring.nextDate,
    lastDate: recurring.lastDate,
    totals: invoiceTotals(recurring.items, recurring.supplyType),
  };
}

/** The next invoices of a schedule with their due dates. */
export function upcomingInvoices(
  recurring: RecurringSchedule & { nextDate: ISODate | null; dueInDays: number },
  count = RECURRING_PREVIEW_COUNT,
): { issueDate: ISODate; dueDate: ISODate }[] {
  return upcomingOccurrences(recurring, recurring.nextDate, count).map((issueDate) => ({
    issueDate,
    dueDate: addDays(issueDate, recurring.dueInDays),
  }));
}

const STATUS_ORDER: Record<RecurringStatus, number> = { active: 0, paused: 1, finished: 2 };

/** Filter by status and customer, active first and soonest next, and cut one page. */
export function queryRecurringViews(
  views: readonly RecurringInvoiceView[],
  query: ListRecurringQuery,
): Page<RecurringInvoiceView> {
  const search = query.search?.toLowerCase();
  const matching = views.filter(
    (v) => (!query.status || v.status === query.status) && (!search || v.customerName.toLowerCase().includes(search)),
  );
  const sorted = [...matching].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.nextDate ?? '').localeCompare(b.nextDate ?? '') ||
      a.customerName.localeCompare(b.customerName),
  );
  return paginate(sorted, query.page, query.pageSize);
}
