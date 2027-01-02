import {
  createExpenseSchema,
  fieldErrors,
  rupeesToPaise,
  type CreateExpenseInput,
  type Expense,
} from '@invoicedesk/shared';
import type { Parsed } from './forms';

/** The expense form as typed: the amount in rupees. */
export const EXPENSE_FIELDS = ['date', 'category', 'amount', 'method', 'payee', 'description'] as const;
export type ExpenseFormValues = Record<(typeof EXPENSE_FIELDS)[number], string>;

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export function expenseFormValues(form: FormData): ExpenseFormValues {
  return Object.fromEntries(EXPENSE_FIELDS.map((name) => [name, text(form, name)])) as ExpenseFormValues;
}

/** A new expense: paid today by UPI unless changed. */
export function emptyExpense(today: string): ExpenseFormValues {
  return { date: today, category: '', amount: '', method: 'upi', payee: '', description: '' };
}

function paiseOrNaN(value: string): number {
  if (value.trim() === '') return Number.NaN;
  try {
    return rupeesToPaise(value);
  } catch {
    return Number.NaN;
  }
}

/**
 * Checks an expense form with the API's schema. For an edit, an emptied payee or description becomes `null` so
 * the API clears it too.
 */
export function parseExpenseForm(values: ExpenseFormValues, mode: 'create' | 'update'): Parsed<CreateExpenseInput> {
  const parsed = createExpenseSchema.safeParse({ ...values, amount: paiseOrNaN(values.amount) });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  if (mode === 'create') return { ok: true, data: parsed.data };
  return {
    ok: true,
    data: { ...parsed.data, payee: parsed.data.payee ?? null, description: parsed.data.description ?? null },
  };
}

export function expenseToFormValues(expense: Expense): ExpenseFormValues {
  return {
    date: expense.date,
    category: expense.category,
    amount: (expense.amount / 100).toFixed(2),
    method: expense.method,
    payee: expense.payee ?? '',
    description: expense.description ?? '',
  };
}

/** The first and last day of the month `YYYY-MM`, for the list's month filter. */
export function monthRange(month: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const [y, m] = [Number(match[1]), Number(match[2])];
  if (m < 1 || m > 12) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
