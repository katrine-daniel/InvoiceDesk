import { z } from 'zod';
import { isValidISODate } from './dates';
import { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from './invoicing';
import { PAYMENT_METHODS, type PaymentMethod } from './payments';
import type { ISODate, Paise } from './types';

/**
 * Expenses: money the business spends outside purchase bills (rent, salaries, travel, fees), recorded with a
 * category so the dashboard can show where the money goes each month. Purchase bills with GST stay bills, so
 * nothing is counted twice.
 */

export const EXPENSE_CATEGORIES = [
  'rent',
  'salaries',
  'utilities',
  'travel',
  'office',
  'marketing',
  'software',
  'professional_fees',
  'bank_charges',
  'repairs',
  'taxes',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  salaries: 'Salaries and wages',
  utilities: 'Electricity, water and internet',
  travel: 'Travel and fuel',
  office: 'Office supplies',
  marketing: 'Marketing',
  software: 'Software and subscriptions',
  professional_fees: 'Professional fees',
  bank_charges: 'Bank charges',
  repairs: 'Repairs and maintenance',
  taxes: 'Taxes and government fees',
  other: 'Other',
};

/** ₹1 crore is far above any single expense of a small business and keeps every sum a safe integer. */
export const MAX_EXPENSE_AMOUNT: Paise = 1_00_00_000_00;

/** An expense as stored. */
export interface Expense {
  id: string;
  date: ISODate;
  category: ExpenseCategory;
  /** What was paid, in paise, including any tax. */
  amount: Paise;
  method: PaymentMethod;
  /** Who was paid; null when not recorded. */
  payee: string | null;
  description: string | null;
}

// ---------------------------------------------------------------------------------------------------------
// Requests

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().trim().max(max).nullable().optional());

const expenseFields = {
  date: z.string().refine(isValidISODate, { message: 'Enter the date it was paid' }),
  category: z.enum(EXPENSE_CATEGORIES, { message: 'Choose a category' }),
  amount: z
    .number({ message: 'Enter the amount' })
    .int('Amounts are whole paise')
    .positive('The amount must be more than zero')
    .max(MAX_EXPENSE_AMOUNT, 'Record expenses of up to ₹1 crore'),
  method: z.enum(PAYMENT_METHODS, { message: 'Choose how it was paid' }),
  payee: optionalText(120),
  description: optionalText(300),
};

/** Why an expense date cannot be used, or null. Expenses are recorded once paid, so never in the future. */
export function expenseDateProblem(date: ISODate, today: ISODate): string | null {
  return date > today ? 'An expense cannot be dated in the future' : null;
}

/** POST /expenses. The API also checks the date with `expenseDateProblem`. */
export const createExpenseSchema = z.object(expenseFields).strict();
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

/** PATCH /expenses/:id: any of the fields; `null` clears the payee or description. */
export const updateExpenseSchema = z
  .object(expenseFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' });
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

const optionalDate = (message: string) =>
  z.preprocess(emptyToUndefined, z.string().refine(isValidISODate, { message }).optional());

/** GET /expenses: a date range, a category, search by payee or description, and pages. */
export const listExpensesQuerySchema = z
  .object({
    from: optionalDate('from must be a date written as YYYY-MM-DD'),
    to: optionalDate('to must be a date written as YYYY-MM-DD'),
    category: z.preprocess(emptyToUndefined, z.enum(EXPENSE_CATEGORIES).optional()),
    search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
    page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
    pageSize: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    ),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must not be after to', path: ['from'] });
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;

// ---------------------------------------------------------------------------------------------------------
// Totals

export interface ExpenseCategoryTotal {
  category: ExpenseCategory;
  amount: Paise;
  count: number;
}

/** Totals per category, largest first (then in the order of the category list). */
export function expenseCategoryTotals(
  expenses: readonly Pick<Expense, 'category' | 'amount'>[],
): ExpenseCategoryTotal[] {
  const totals = new Map<ExpenseCategory, ExpenseCategoryTotal>();
  for (const e of expenses) {
    const row = totals.get(e.category) ?? { category: e.category, amount: 0, count: 0 };
    row.amount += e.amount;
    row.count += 1;
    totals.set(e.category, row);
  }
  return [...totals.values()].sort(
    (a, b) => b.amount - a.amount || EXPENSE_CATEGORIES.indexOf(a.category) - EXPENSE_CATEGORIES.indexOf(b.category),
  );
}

/** A page of expenses with the total of every expense the filter matches, not only this page's. */
export interface ExpensePage {
  data: Expense[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Sum of every matching expense, in paise. */
  amount: Paise;
  byCategory: ExpenseCategoryTotal[];
}
