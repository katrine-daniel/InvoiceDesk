import { describe, expect, it } from 'vitest';
import {
  checkPayment,
  describeReminderStep,
  fieldErrors,
  formatLongDate,
  invoiceView,
  listRemindersQuerySchema,
  paymentHistory,
  planReminders,
  recordPaymentSchema,
  reminderEmail,
  reminderKey,
  reminderRunSchema,
  reminderStepFor,
  type Invoice,
  type PaymentRecord,
} from '../src';

const payment = (id: string, date: string, amount: number, recordedAt = `${date}T10:00:00.000Z`): PaymentRecord => ({
  id,
  date,
  amount,
  method: 'upi',
  reference: null,
  notes: null,
  recordedBy: null,
  recordedAt,
});

describe('recording payments', () => {
  it('accepts a payment and tidies optional fields', () => {
    const parsed = recordPaymentSchema.parse({
      date: '2026-12-18',
      amount: 50_000,
      method: 'bank_transfer',
      reference: '  UTR123  ',
      notes: '',
    });
    expect(parsed).toEqual({ date: '2026-12-18', amount: 50_000, method: 'bank_transfer', reference: 'UTR123' });
  });

  it('refuses zero, fractional and unknown amounts, methods and dates', () => {
    const result = recordPaymentSchema.safeParse({ date: '2026-02-30', amount: 10.5, method: 'gold', extra: 1 });
    expect(result.success).toBe(false);
    expect(Object.keys(fieldErrors(result.error!)).sort()).toEqual(['_', 'amount', 'date', 'method']);
    expect(recordPaymentSchema.safeParse({ date: '2026-12-01', amount: 0, method: 'cash' }).success).toBe(false);
  });

  const sent = { state: 'sent', issueDate: '2026-12-01', balanceDue: 100_000 };

  it('allows part and full payments up to the balance', () => {
    expect(checkPayment(sent, { date: '2026-12-10', amount: 40_000 }, '2026-12-18')).toBeNull();
    expect(checkPayment(sent, { date: '2026-12-18', amount: 100_000 }, '2026-12-18')).toBeNull();
  });

  it('refuses overpayments, odd dates and invoices that cannot take payments', () => {
    const today = '2026-12-18';
    expect(checkPayment(sent, { date: today, amount: 100_001 }, today)).toEqual({
      field: 'amount',
      message: 'That is more than the balance due of ₹1,000.00',
    });
    expect(checkPayment(sent, { date: '2026-11-30', amount: 1 }, today)?.field).toBe('date');
    expect(checkPayment(sent, { date: '2026-12-19', amount: 1 }, today)?.message).toMatch(/future/);
    expect(checkPayment({ ...sent, state: 'draft' }, { date: today, amount: 1 }, today)?.message).toMatch(/sent/);
    expect(checkPayment({ ...sent, state: 'cancelled' }, { date: today, amount: 1 }, today)?.message).toMatch(
      /cancelled/,
    );
    expect(checkPayment({ ...sent, balanceDue: 0 }, { date: today, amount: 1 }, today)?.message).toMatch(/paid/);
  });

  it('lists the history oldest first with the balance after each payment', () => {
    const history = paymentHistory('inv_1', 100_000, [
      payment('p3', '2026-12-12', 30_000),
      payment('p1', '2026-12-05', 20_000, '2026-12-05T12:00:00.000Z'),
      payment('p2', '2026-12-05', 10_000, '2026-12-05T09:00:00.000Z'),
    ]);
    expect(history.payments.map((p) => [p.id, p.balanceAfter])).toEqual([
      ['p2', 90_000],
      ['p1', 70_000],
      ['p3', 40_000],
    ]);
    expect(history).toMatchObject({ total: 100_000, amountPaid: 60_000, balanceDue: 40_000 });
    expect(paymentHistory('inv_2', 500, []).balanceDue).toBe(500);
  });

  it('takes credit notes off the total before the payments', () => {
    const history = paymentHistory('inv_3', 100_000, [payment('p1', '2026-12-05', 50_000)], 30_000);
    expect(history.payments[0]?.balanceAfter).toBe(20_000);
    expect(history).toMatchObject({ credited: 30_000, amountPaid: 50_000, balanceDue: 20_000 });
  });
});

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'inv_1',
  number: 'INV-0001',
  customerName: 'Patil Boutique',
  issueDate: '2026-12-01',
  dueDate: '2026-12-20',
  supplyType: 'intra_state',
  state: 'sent',
  items: [{ description: 'Banner', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  payments: [],
  ...overrides,
});

describe('reminder schedule', () => {
  const step = (today: string, overrides: Partial<Invoice> = {}) =>
    reminderStepFor(invoiceView(invoice(overrides), today), today);

  it('reminds three days before, on the due date and on set days after it', () => {
    expect(step('2026-12-16')).toBeNull();
    expect(step('2026-12-17')).toEqual({ kind: 'before_due', offsetDays: 3 });
    expect(step('2026-12-19')).toEqual({ kind: 'before_due', offsetDays: 3 });
    expect(step('2026-12-20')).toEqual({ kind: 'due_today', offsetDays: 0 });
    expect(step('2026-12-21')).toEqual({ kind: 'overdue', offsetDays: 1 });
    expect(step('2026-12-26')).toEqual({ kind: 'overdue', offsetDays: 1 });
    expect(step('2026-12-27')).toEqual({ kind: 'overdue', offsetDays: 7 });
    expect(step('2027-01-04')).toEqual({ kind: 'overdue', offsetDays: 15 });
    expect(step('2027-01-19')).toEqual({ kind: 'overdue', offsetDays: 30 });
    expect(step('2027-02-18')).toEqual({ kind: 'overdue', offsetDays: 60 });
    expect(step('2027-03-19')).toEqual({ kind: 'overdue', offsetDays: 60 });
    expect(step('2027-03-20')).toEqual({ kind: 'overdue', offsetDays: 90 });
  });

  it('never reminds about drafts, cancelled or paid invoices', () => {
    expect(step('2026-12-25', { state: 'draft' })).toBeNull();
    expect(step('2026-12-25', { state: 'cancelled' })).toBeNull();
    expect(step('2026-12-25', { payments: [{ date: '2026-12-10', amount: 118_000 }] })).toBeNull();
    expect(step('2026-12-25', { payments: [{ date: '2026-12-10', amount: 18_000 }] })).toEqual({
      kind: 'overdue',
      offsetDays: 1,
    });
  });

  it('plans one reminder per invoice and skips sent ones and customers without email', () => {
    const today = '2026-12-27';
    const a = invoiceView(invoice({ id: 'a', number: 'INV-0010' }), today);
    const b = invoiceView(invoice({ id: 'b', number: 'INV-0002' }), today);
    const c = invoiceView(invoice({ id: 'c', number: 'INV-0003' }), today);
    const notYet = invoiceView(invoice({ id: 'd', dueDate: '2027-01-30' }), today);
    const sent = new Set([reminderKey('b', { kind: 'overdue', offsetDays: 7 })]);
    const plan = planReminders(
      [
        { invoice: a, customerEmail: 'a@example.com' },
        { invoice: b, customerEmail: 'b@example.com' },
        { invoice: c, customerEmail: null },
        { invoice: notYet, customerEmail: 'd@example.com' },
      ],
      today,
      sent,
    );
    expect(plan.map((p) => [p.invoiceNumber, p.skip])).toEqual([
      ['INV-0002', 'already_sent'],
      ['INV-0003', 'no_email'],
      ['INV-0010', null],
    ]);
    expect(plan[2]).toMatchObject({ recipient: 'a@example.com', balanceDue: 118_000, step: { offsetDays: 7 } });
  });

  it('writes a clear reminder email', () => {
    const base = {
      businessName: 'Asha Tailors (demo)',
      customerName: 'Patil Boutique',
      invoiceNumber: 'INV-0001',
      issueDate: '2026-12-01',
      dueDate: '2026-12-20',
      total: 118_000,
      balanceDue: 118_000,
    };
    const before = reminderEmail({ ...base, step: { kind: 'before_due', offsetDays: 3 } });
    expect(before.subject).toBe('Invoice INV-0001: ₹1,180.00 due on 20 Dec 2026');
    expect(before.text).toContain('Dear Patil Boutique,');
    expect(before.text.trim().endsWith('Asha Tailors (demo)')).toBe(true);
    expect(reminderEmail({ ...base, step: { kind: 'due_today', offsetDays: 0 } }).subject).toMatch(/due today/);
    const overdue = reminderEmail({ ...base, balanceDue: 18_000, step: { kind: 'overdue', offsetDays: 7 } });
    expect(overdue.subject).toBe('Overdue: invoice INV-0001 (₹180.00, due 20 Dec 2026)');
    expect(overdue.text).toContain('Balance due: ₹180.00 (of ₹1,180.00; thank you for the part payment)');
    expect(overdue.text).toContain('arrange the payment');
  });

  it('describes steps and reads queries', () => {
    expect(describeReminderStep({ kind: 'before_due', offsetDays: 3 })).toBe('3 days before due');
    expect(describeReminderStep({ kind: 'overdue', offsetDays: 1 })).toBe('1 day overdue');
    expect(describeReminderStep({ kind: 'due_today', offsetDays: 0 })).toBe('On due date');
    expect(formatLongDate('2027-01-05')).toBe('5 Jan 2027');
    expect(reminderRunSchema.parse({ today: '' })).toEqual({});
    expect(reminderRunSchema.safeParse({ today: '2026-13-01' }).success).toBe(false);
    expect(listRemindersQuerySchema.parse({ status: 'failed', page: '2' })).toEqual({
      status: 'failed',
      page: 2,
      pageSize: 20,
    });
  });
});
