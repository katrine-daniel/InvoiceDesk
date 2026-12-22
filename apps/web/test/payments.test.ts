import { describe, expect, it } from 'vitest';
import { defaultPaymentValues, errorSummary, parsePaymentForm, paymentFormValues } from '../lib/payments';
import { runSummary, splitPlan } from '../lib/reminders';

function paymentForm(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

describe('payment form', () => {
  it('turns typed rupees into paise', () => {
    const values = paymentFormValues(
      paymentForm({ date: '2026-12-18', amount: '₹ 1,250.50', method: 'cheque', reference: '000123', notes: '' }),
    );
    expect(parsePaymentForm(values)).toEqual({
      ok: true,
      data: { date: '2026-12-18', amount: 125_050, method: 'cheque', reference: '000123' },
    });
  });

  it('explains what is wrong', () => {
    const parsed = parsePaymentForm(paymentFormValues(paymentForm({ date: '', amount: '12.345', method: 'gold' })));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors).toEqual({
        date: 'Enter the payment date',
        amount: 'Enter an amount in rupees, like 1,250.50',
        method: 'Choose how the money was paid',
      });
      expect(errorSummary(parsed.errors)).toBe(
        'Enter the payment date · Enter an amount in rupees, like 1,250.50 · Choose how the money was paid',
      );
    }
    const empty = parsePaymentForm(paymentFormValues(paymentForm({ date: '2026-12-18', amount: '', method: 'upi' })));
    expect(empty.ok || empty.errors.amount).toBe('Enter the amount received');
  });

  it('starts at today and the full balance', () => {
    expect(defaultPaymentValues('2026-12-18', 1_18_000_00)).toEqual({
      date: '2026-12-18',
      amount: '1,18,000.00',
      method: 'upi',
      reference: '',
      notes: '',
    });
    // The prefilled amount is accepted as typed.
    const parsed = parsePaymentForm(defaultPaymentValues('2026-12-18', 1_18_000_00));
    expect(parsed.ok && parsed.data.amount).toBe(1_18_000_00);
  });
});

describe('reminders page', () => {
  it('sums up a run', () => {
    expect(runSummary({})).toBeNull();
    expect(runSummary({ sent: '1', failed: '0', skipped: '0' })).toBe('1 reminder sent.');
    expect(runSummary({ sent: '0', failed: '2', skipped: '3' })).toBe(
      '0 reminders sent, 2 failed (they will be tried again on the next run), 3 skipped.',
    );
    expect(runSummary({ sent: 'lots' })).toBe('0 reminders sent.');
  });

  it('splits the plan into reminders to send and skipped ones', () => {
    const base = {
      customerName: 'X',
      recipient: 'x@example.com',
      step: { kind: 'overdue' as const, offsetDays: 1 },
      balanceDue: 100,
    };
    const plan = [
      { ...base, invoiceId: 'a', invoiceNumber: 'INV-1', skip: null },
      { ...base, invoiceId: 'b', invoiceNumber: 'INV-2', skip: 'no_email' as const, recipient: null },
    ];
    const { toSend, skipped } = splitPlan(plan);
    expect(toSend.map((p) => p.invoiceId)).toEqual(['a']);
    expect(skipped.map((p) => p.invoiceId)).toEqual(['b']);
  });
});
