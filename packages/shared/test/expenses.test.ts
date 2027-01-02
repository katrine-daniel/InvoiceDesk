import { describe, expect, it } from 'vitest';
import {
  buildAnalytics,
  createExpenseSchema,
  expenseCategoryTotals,
  expenseDateProblem,
  listExpensesQuerySchema,
  updateExpenseSchema,
  type Expense,
} from '../src';

const expense = (over: Partial<Expense>): Expense => ({
  id: 'e1',
  date: '2026-12-05',
  category: 'rent',
  amount: 25_000_00,
  method: 'bank_transfer',
  payee: 'Landlord',
  description: null,
  ...over,
});

describe('expense requests', () => {
  const body = {
    date: '2026-12-05',
    category: 'travel',
    amount: 1_250_00,
    method: 'upi',
    payee: '',
    description: 'Fuel',
  };

  it('accepts an expense and treats empty text as not given', () => {
    expect(createExpenseSchema.parse(body)).toEqual({
      date: '2026-12-05',
      category: 'travel',
      amount: 1_250_00,
      method: 'upi',
      payee: undefined,
      description: 'Fuel',
    });
  });

  it('rejects unknown categories, zero or fractional amounts and huge ones', () => {
    expect(createExpenseSchema.safeParse({ ...body, category: 'food' }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ ...body, amount: 0 }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ ...body, amount: 10.5 }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ ...body, amount: 1_00_00_000_01 }).success).toBe(false);
    expect(updateExpenseSchema.safeParse({}).success).toBe(false);
    expect(updateExpenseSchema.parse({ payee: null })).toEqual({ payee: null });
  });

  it('never dates an expense in the future', () => {
    expect(expenseDateProblem('2026-12-05', '2026-12-05')).toBeNull();
    expect(expenseDateProblem('2026-12-06', '2026-12-05')).toMatch(/future/);
  });

  it('checks the list filters', () => {
    expect(listExpensesQuerySchema.parse({ from: '', category: 'rent' })).toMatchObject({ category: 'rent', page: 1 });
    expect(listExpensesQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success).toBe(false);
    expect(listExpensesQuerySchema.safeParse({ category: 'food' }).success).toBe(false);
  });
});

describe('expense totals', () => {
  it('adds up each category, largest first', () => {
    expect(
      expenseCategoryTotals([
        expense({ category: 'travel', amount: 500_00 }),
        expense({ category: 'rent', amount: 25_000_00 }),
        expense({ category: 'travel', amount: 700_00 }),
        expense({ category: 'office', amount: 1_200_00 }),
      ]),
    ).toEqual([
      { category: 'rent', amount: 25_000_00, count: 1 },
      { category: 'travel', amount: 1_200_00, count: 2 },
      { category: 'office', amount: 1_200_00, count: 1 },
    ]);
  });

  it('counts expenses paid in the period as money out, per month and per category, on the dashboard', () => {
    const result = buildAnalytics({
      from: '2026-11-01',
      to: '2026-12-31',
      today: '2026-12-31',
      invoices: [],
      bills: [],
      expenses: [
        expense({ id: 'a', date: '2026-11-10' }),
        expense({ id: 'b', date: '2026-12-02', category: 'travel', amount: 900_00, payee: null }),
        expense({ id: 'c', date: '2026-10-31' }),
      ],
    });
    expect(result.expenses).toEqual({
      total: 25_900_00,
      byMonth: [
        { month: '2026-11', amount: 25_000_00 },
        { month: '2026-12', amount: 900_00 },
      ],
      byCategory: [
        { category: 'rent', amount: 25_000_00, count: 1 },
        { category: 'travel', amount: 900_00, count: 1 },
      ],
    });
    expect(result.cashFlow.map((m) => m.moneyOut)).toEqual([25_000_00, 900_00]);
    expect(result.recentActivity[0]).toMatchObject({ type: 'expense_paid', id: 'b', name: null, amount: 900_00 });
  });

  it('shows no expenses when there are none', () => {
    const result = buildAnalytics({
      from: '2026-12-01',
      to: '2026-12-31',
      today: '2026-12-31',
      invoices: [],
      bills: [],
    });
    expect(result.expenses).toEqual({ total: 0, byMonth: [{ month: '2026-12', amount: 0 }], byCategory: [] });
  });
});
