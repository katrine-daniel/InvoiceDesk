import { z } from 'zod';
import { daysBetween, isValidISODate } from './dates';
import { formatINR } from './money';
import { listQueryFields } from './invoicing';
import type { ISODate, Paise } from './types';
import type { InvoiceView } from './view';

/**
 * Payment reminders: which reminder an invoice is due for on a given day, the key that makes sure each one
 * goes out only once, and the email text. The API sends them; these rules decide what to send.
 */

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const REMINDER_KINDS = ['before_due', 'due_today', 'overdue'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/**
 * When reminders go out: once a few days before the due date, on the due date, and after it on the days
 * listed, then every `repeatEveryDays` while the invoice stays unpaid.
 */
export const REMINDER_SCHEDULE = {
  beforeDueDays: 3,
  overdueDays: [1, 7, 15, 30],
  repeatEveryDays: 30,
} as const;

/** One step of the schedule. `offsetDays` is days before the due date for `before_due`, after it for `overdue`. */
export interface ReminderStep {
  kind: ReminderKind;
  offsetDays: number;
}

/**
 * The step an invoice has reached today, or null when nothing is owed or it is too early. Only the latest
 * step counts: if the job did not run for a week, the customer gets one reminder, not every one missed.
 */
export function reminderStepFor(
  invoice: Pick<InvoiceView, 'state' | 'dueDate' | 'balanceDue'>,
  today: ISODate,
  schedule: typeof REMINDER_SCHEDULE = REMINDER_SCHEDULE,
): ReminderStep | null {
  if (invoice.state !== 'sent' || invoice.balanceDue <= 0) return null;
  const late = daysBetween(invoice.dueDate, today);
  if (late < 0)
    return -late <= schedule.beforeDueDays ? { kind: 'before_due', offsetDays: schedule.beforeDueDays } : null;
  if (late === 0) return { kind: 'due_today', offsetDays: 0 };
  const last = schedule.overdueDays[schedule.overdueDays.length - 1]!;
  if (late >= last + schedule.repeatEveryDays) {
    const repeats = Math.floor((late - last) / schedule.repeatEveryDays);
    return { kind: 'overdue', offsetDays: last + repeats * schedule.repeatEveryDays };
  }
  const reached = schedule.overdueDays.filter((d) => d <= late);
  return { kind: 'overdue', offsetDays: reached[reached.length - 1]! };
}

/** Identifies one reminder of one invoice; the database keeps it unique, so a reminder is never sent twice. */
export function reminderKey(invoiceId: string, step: ReminderStep): string {
  return `${invoiceId}:${step.kind}:${step.offsetDays}`;
}

export const REMINDER_STATUSES = ['pending', 'sent', 'failed'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

/** A reminder as stored and listed. */
export interface ReminderRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  recipient: string;
  kind: ReminderKind;
  offsetDays: number;
  status: ReminderStatus;
  subject: string;
  /** Why sending failed, when it did. */
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

/** An unpaid invoice with what a reminder needs to know about its customer. */
export interface ReminderCandidate {
  invoice: InvoiceView;
  customerEmail: string | null;
}

export type ReminderSkipReason = 'no_email' | 'already_sent';

/** What today's run would do (or did) for one invoice. */
export interface PlannedReminder {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  recipient: string | null;
  step: ReminderStep;
  balanceDue: Paise;
  /** Null when the reminder will be sent. */
  skip: ReminderSkipReason | null;
}

/** Every invoice that has reached a reminder step today, marking the ones that will be skipped and why. */
export function planReminders(
  candidates: readonly ReminderCandidate[],
  today: ISODate,
  alreadySent: ReadonlySet<string>,
): PlannedReminder[] {
  const plan: PlannedReminder[] = [];
  for (const { invoice, customerEmail } of candidates) {
    const step = reminderStepFor(invoice, today);
    if (!step) continue;
    plan.push({
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      customerName: invoice.customerName,
      recipient: customerEmail,
      step,
      balanceDue: invoice.balanceDue,
      skip: alreadySent.has(reminderKey(invoice.id, step)) ? 'already_sent' : customerEmail ? null : 'no_email',
    });
  }
  return plan.sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber, 'en', { numeric: true }));
}

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "31 Dec 2026". */
export function formatLongDate(date: ISODate): string {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

export interface ReminderEmailInput {
  businessName: string;
  customerName: string;
  invoiceNumber: string;
  issueDate: ISODate;
  dueDate: ISODate;
  total: Paise;
  balanceDue: Paise;
  step: ReminderStep;
}

export interface EmailMessage {
  subject: string;
  text: string;
}

/** A short, polite plain-text reminder. */
export function reminderEmail(input: ReminderEmailInput): EmailMessage {
  const { step } = input;
  const balance = formatINR(input.balanceDue);
  const due = formatLongDate(input.dueDate);
  const subject =
    step.kind === 'before_due'
      ? `Invoice ${input.invoiceNumber}: ${balance} due on ${due}`
      : step.kind === 'due_today'
        ? `Invoice ${input.invoiceNumber}: ${balance} is due today`
        : `Overdue: invoice ${input.invoiceNumber} (${balance}, due ${due})`;
  const opening =
    step.kind === 'before_due'
      ? `This is a friendly reminder that invoice ${input.invoiceNumber} is due on ${due}.`
      : step.kind === 'due_today'
        ? `This is a friendly reminder that invoice ${input.invoiceNumber} is due today, ${due}.`
        : `Our records show that invoice ${input.invoiceNumber}, due on ${due}, is still unpaid.`;
  const partly =
    input.balanceDue < input.total ? ` (of ${formatINR(input.total)}; thank you for the part payment)` : '';
  const text = [
    `Dear ${input.customerName},`,
    '',
    opening,
    '',
    `Invoice: ${input.invoiceNumber} dated ${formatLongDate(input.issueDate)}`,
    `Balance due: ${balance}${partly}`,
    '',
    step.kind === 'overdue'
      ? 'Please arrange the payment at the earliest. If you have already paid, please ignore this message and share the payment reference with us.'
      : 'If you have already paid, please ignore this message.',
    '',
    'Regards,',
    input.businessName,
  ].join('\n');
  return { subject, text };
}

/** POST /reminders/run and GET /reminders/preview: optional `today` for testing the schedule. */
export const reminderRunSchema = z
  .object({
    today: z.preprocess(
      blankToUndefined,
      z.string().refine(isValidISODate, { message: 'today must be a date written as YYYY-MM-DD' }).optional(),
    ),
  })
  .strict();
export type ReminderRunInput = z.infer<typeof reminderRunSchema>;

/** What one run of the reminder job did. */
export interface ReminderRunResult {
  today: ISODate;
  sent: number;
  failed: number;
  skipped: number;
  reminders: (PlannedReminder & { status: ReminderStatus | 'skipped'; error?: string })[];
}

/** GET /reminders?invoiceId=&status=&page=&pageSize= */
export const listRemindersQuerySchema = z.object({
  invoiceId: z.preprocess(blankToUndefined, z.string().max(64).optional()),
  status: z.preprocess(blankToUndefined, z.enum(REMINDER_STATUSES).optional()),
  page: listQueryFields.page,
  pageSize: listQueryFields.pageSize,
});
export type ListRemindersQuery = z.infer<typeof listRemindersQuerySchema>;

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  before_due: 'Before due date',
  due_today: 'On due date',
  overdue: 'Overdue',
};

/** "3 days before due", "On due date", "7 days overdue". */
export function describeReminderStep(step: ReminderStep): string {
  const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  if (step.kind === 'before_due') return `${days(step.offsetDays)} before due`;
  if (step.kind === 'due_today') return 'On due date';
  return `${days(step.offsetDays)} overdue`;
}
