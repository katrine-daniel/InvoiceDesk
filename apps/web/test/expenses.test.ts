import { describe, expect, it } from 'vitest';
import { emptyExpense, expenseFormValues, expenseToFormValues, monthRange, parseExpenseForm } from '../lib/expenses';

const values = {
  date: '2026-12-01',
  category: 'rent',
  amount: '25,000',
  method: 'bank_transfer',
  payee: 'Landlord',
  description: '',
};

describe('the expense form', () => {
  it('reads the fields and sends the amount in paise', () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    expect(expenseFormValues(form)).toEqual(values);
    expect(parseExpenseForm(values, 'create')).toMatchObject({
      ok: true,
      data: { date: '2026-12-01', category: 'rent', amount: 25_000_00, method: 'bank_transfer', payee: 'Landlord' },
    });
  });

  it('clears an emptied payee or description when editing', () => {
    expect(parseExpenseForm({ ...values, payee: '' }, 'update')).toMatchObject({
      ok: true,
      data: { payee: null, description: null },
    });
  });

  it('reports a missing category and amount', () => {
    const result = parseExpenseForm(emptyExpense('2026-12-15'), 'create');
    expect(result.ok ? [] : Object.keys(result.errors).sort()).toEqual(['amount', 'category']);
  });

  it('fills the edit form from an expense', () => {
    expect(
      expenseToFormValues({
        id: 'e1',
        date: '2026-12-01',
        category: 'travel',
        amount: 1_250_50,
        method: 'upi',
        payee: null,
        description: 'Fuel',
      }),
    ).toEqual({
      date: '2026-12-01',
      category: 'travel',
      amount: '1250.50',
      method: 'upi',
      payee: '',
      description: 'Fuel',
    });
  });

  it('turns a month into its first and last day', () => {
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2026-13')).toBeNull();
    expect(monthRange('December')).toBeNull();
  });
});
