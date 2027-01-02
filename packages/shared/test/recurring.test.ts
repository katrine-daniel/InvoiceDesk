import { describe, expect, it } from 'vitest';
import {
  addMonths,
  createRecurringSchema,
  dueOccurrences,
  listRecurringQuerySchema,
  nextOccurrence,
  occurrenceDate,
  queryRecurringViews,
  recurringActionProblem,
  recurringStatus,
  recurringView,
  upcomingInvoices,
  updateRecurringSchema,
  type RecurringInvoice,
  type RecurringSchedule,
} from '../src';

const monthly: RecurringSchedule = { frequency: 'monthly', startDate: '2027-01-31', endDate: null };

const recurring = (over: Partial<RecurringInvoice> = {}): RecurringInvoice => ({
  id: 'r1',
  customerId: 'c1',
  customerName: 'Patil Boutique',
  frequency: 'monthly',
  startDate: '2027-01-01',
  endDate: null,
  dueInDays: 15,
  supplyType: 'intra_state',
  paused: false,
  nextDate: '2027-02-01',
  lastDate: '2027-01-01',
  // ₹1,000 at 18% in the same state: ₹90 CGST and ₹90 SGST.
  items: [{ description: 'Monthly maintenance', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
  ...over,
});

describe('addMonths', () => {
  it('keeps the day, or uses the last day of a shorter month', () => {
    expect(addMonths('2027-01-15', 1)).toBe('2027-02-15');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29');
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(() => addMonths('2027-01-01', 1.5)).toThrow(RangeError);
  });
});

describe('schedule dates', () => {
  it('counts every date from the start, so short months do not pull later dates back', () => {
    expect([0, 1, 2, 3].map((i) => occurrenceDate(monthly, i))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(occurrenceDate({ frequency: 'weekly', startDate: '2027-01-04' }, 2)).toBe('2027-01-18');
    expect(occurrenceDate({ frequency: 'quarterly', startDate: '2027-01-01' }, 3)).toBe('2027-10-01');
    expect(occurrenceDate({ frequency: 'yearly', startDate: '2028-02-29' }, 1)).toBe('2029-02-28');
  });

  it('finds the next date after a given day, or the start', () => {
    expect(nextOccurrence(monthly, null)).toBe('2027-01-31');
    expect(nextOccurrence(monthly, '2026-12-01')).toBe('2027-01-31');
    expect(nextOccurrence(monthly, '2027-01-31')).toBe('2027-02-28');
    expect(nextOccurrence(monthly, '2027-02-28')).toBe('2027-03-31');
    expect(nextOccurrence(monthly, '2031-06-10')).toBe('2031-06-30');
    expect(nextOccurrence({ frequency: 'weekly', startDate: '2027-01-04', endDate: null }, '2027-01-11')).toBe(
      '2027-01-18',
    );
  });

  it('stops at the end date', () => {
    const ending = { ...monthly, endDate: '2027-03-15' };
    expect(nextOccurrence(ending, '2027-01-31')).toBe('2027-02-28');
    expect(nextOccurrence(ending, '2027-02-28')).toBeNull();
  });

  it('lists the dates due by today, oldest first and at most a run’s worth', () => {
    expect(dueOccurrences(monthly, '2027-01-31', '2027-03-30')).toEqual(['2027-01-31', '2027-02-28']);
    expect(dueOccurrences(monthly, '2027-01-31', '2027-01-30')).toEqual([]);
    expect(dueOccurrences(monthly, null, '2030-01-01')).toEqual([]);
    const weekly: RecurringSchedule = { frequency: 'weekly', startDate: '2027-01-01', endDate: null };
    expect(dueOccurrences(weekly, '2027-01-01', '2028-01-01')).toHaveLength(12);
    expect(dueOccurrences(weekly, '2027-01-01', '2028-01-01', 3)).toEqual(['2027-01-01', '2027-01-08', '2027-01-15']);
  });

  it('previews the coming invoices with their due dates', () => {
    expect(upcomingInvoices({ ...monthly, nextDate: '2027-02-28', dueInDays: 10 }, 2)).toEqual([
      { issueDate: '2027-02-28', dueDate: '2027-03-10' },
      { issueDate: '2027-03-31', dueDate: '2027-04-10' },
    ]);
    expect(upcomingInvoices({ ...monthly, endDate: '2027-02-01', nextDate: '2027-01-31', dueInDays: 0 })).toEqual([
      { issueDate: '2027-01-31', dueDate: '2027-01-31' },
    ]);
  });
});

describe('status and actions', () => {
  it('is finished without a next date, otherwise paused or active', () => {
    expect(recurringStatus({ paused: false, nextDate: '2027-02-01' })).toBe('active');
    expect(recurringStatus({ paused: true, nextDate: '2027-02-01' })).toBe('paused');
    expect(recurringStatus({ paused: true, nextDate: null })).toBe('finished');
  });

  it('allows pausing active schedules, resuming paused ones and generating only while active', () => {
    const active = { paused: false, nextDate: '2027-02-01' };
    const paused = { paused: true, nextDate: '2027-02-01' };
    expect(recurringActionProblem(active, 'pause')).toBeNull();
    expect(recurringActionProblem(active, 'generate')).toBeNull();
    expect(recurringActionProblem(active, 'resume')).toMatch(/not paused/);
    expect(recurringActionProblem(paused, 'resume')).toBeNull();
    expect(recurringActionProblem(paused, 'pause')).toMatch(/already paused/);
    expect(recurringActionProblem(paused, 'generate')).toMatch(/Resume/);
    expect(recurringActionProblem({ paused: false, nextDate: null }, 'generate')).toMatch(/ended/);
  });
});

describe('requests', () => {
  const body = {
    customerId: 'c1',
    frequency: 'monthly',
    startDate: '2027-01-01',
    items: [{ description: 'Maintenance', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  };

  it('accepts a schedule, with 15 days to pay and no end by default', () => {
    const parsed = createRecurringSchema.parse({ ...body, endDate: '' });
    expect(parsed).toMatchObject({ dueInDays: 15, endDate: null });
  });

  it('rejects unknown frequencies, an end before the start and odd days to pay', () => {
    expect(createRecurringSchema.safeParse({ ...body, frequency: 'daily' }).success).toBe(false);
    const early = createRecurringSchema.safeParse({ ...body, endDate: '2026-12-31' });
    expect(early.success).toBe(false);
    expect(early.error?.issues[0]?.path).toEqual(['endDate']);
    expect(createRecurringSchema.safeParse({ ...body, dueInDays: 1.5 }).success).toBe(false);
    expect(createRecurringSchema.safeParse({ ...body, dueInDays: 400 }).success).toBe(false);
  });

  it('takes any field on update, and null to remove the end date', () => {
    expect(updateRecurringSchema.parse({ endDate: null })).toEqual({ endDate: null });
    expect(updateRecurringSchema.safeParse({}).success).toBe(false);
    expect(updateRecurringSchema.safeParse({ extra: 1 }).success).toBe(false);
  });
});

describe('views', () => {
  it('shows the status and the totals of each invoice', () => {
    expect(recurringView(recurring())).toMatchObject({
      status: 'active',
      nextDate: '2027-02-01',
      totals: { taxable: 100_000, cgst: 9_000, sgst: 9_000, total: 118_000 },
    });
  });

  it('lists active schedules first, soonest next, and filters by status and customer', () => {
    const views = [
      recurringView(recurring({ id: 'a', nextDate: '2027-03-01' })),
      recurringView(recurring({ id: 'b', nextDate: null })),
      recurringView(recurring({ id: 'c', paused: true })),
      recurringView(recurring({ id: 'd', nextDate: '2027-02-10', customerName: 'Kapoor & Sons' })),
    ];
    const all = queryRecurringViews(views, listRecurringQuerySchema.parse({}));
    expect(all.data.map((v) => v.id)).toEqual(['d', 'a', 'c', 'b']);
    const paused = queryRecurringViews(views, listRecurringQuerySchema.parse({ status: 'paused' }));
    expect(paused.data.map((v) => v.id)).toEqual(['c']);
    const kapoor = queryRecurringViews(views, listRecurringQuerySchema.parse({ search: 'kapoor' }));
    expect(kapoor.total).toBe(1);
  });
});
