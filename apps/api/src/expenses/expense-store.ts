import { expenseFields, fromISODate, toCoreExpense, type Prisma, type PrismaClient } from '@invoicedesk/db';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategoryTotal,
  type ExpensePage,
  type ISODate,
  type ListExpensesQuery,
} from '@invoicedesk/shared';

/** An expense's fields as stored; the payee and description are null when not given. */
export type ExpenseData = Omit<Expense, 'id'>;

/**
 * Expenses of one business. Every method takes the business id, and an expense of another business is treated
 * exactly like one that does not exist. Tests use an in-memory version.
 */
export interface ExpenseStore {
  /** Newest first; with the sum and the category totals of every expense the filter matches. */
  list(businessId: string, query: ListExpensesQuery): Promise<ExpensePage>;
  /** Every expense paid from `from` to `to`, both inclusive, for the dashboard. */
  listBetween(businessId: string, from: ISODate, to: ISODate): Promise<Expense[]>;
  get(businessId: string, id: string): Promise<Expense | null>;
  create(businessId: string, data: ExpenseData): Promise<Expense>;
  /** Null when there is no such expense in the business. */
  update(businessId: string, id: string, patch: Partial<ExpenseData>): Promise<Expense | null>;
  delete(businessId: string, id: string): Promise<boolean>;
}

export const EXPENSE_STORE = Symbol('EXPENSE_STORE');

const order = (a: ExpenseCategoryTotal, b: ExpenseCategoryTotal) =>
  b.amount - a.amount || EXPENSE_CATEGORIES.indexOf(a.category) - EXPENSE_CATEGORIES.indexOf(b.category);

export class PrismaExpenseStore implements ExpenseStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, { from, to, category, search, page, pageSize }: ListExpensesQuery) {
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.ExpenseWhereInput = {
      businessId,
      ...(from || to
        ? { date: { ...(from ? { gte: fromISODate(from) } : {}), ...(to ? { lte: fromISODate(to) } : {}) } }
        : {}),
      ...(category ? { category } : {}),
      ...(contains ? { OR: [{ payee: contains }, { description: contains }] } : {}),
    };
    const [rows, total, groups] = await this.prisma.$transaction([
      this.prisma.expense.findMany({
        where,
        select: expenseFields,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: { category: 'asc' },
      }),
    ]);
    const byCategory = groups
      .map((g) => ({
        category: g.category,
        amount: g._sum?.amount ?? 0,
        count: typeof g._count === 'object' ? (g._count._all ?? 0) : 0,
      }))
      .sort(order);
    return {
      data: rows.map(toCoreExpense),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      amount: byCategory.reduce((sum, c) => sum + c.amount, 0),
      byCategory,
    };
  }

  async listBetween(businessId: string, from: ISODate, to: ISODate): Promise<Expense[]> {
    const rows = await this.prisma.expense.findMany({
      where: { businessId, date: { gte: fromISODate(from), lte: fromISODate(to) } },
      select: expenseFields,
      orderBy: { date: 'asc' },
    });
    return rows.map(toCoreExpense);
  }

  async get(businessId: string, id: string): Promise<Expense | null> {
    const row = await this.prisma.expense.findFirst({ where: { id, businessId }, select: expenseFields });
    return row ? toCoreExpense(row) : null;
  }

  async create(businessId: string, data: ExpenseData): Promise<Expense> {
    const row = await this.prisma.expense.create({
      data: { ...data, date: fromISODate(data.date), businessId },
      select: expenseFields,
    });
    return toCoreExpense(row);
  }

  async update(businessId: string, id: string, patch: Partial<ExpenseData>): Promise<Expense | null> {
    const { date, ...rest } = patch;
    // updateMany with the business id in the filter: an expense of another business is never touched.
    const { count } = await this.prisma.expense.updateMany({
      where: { id, businessId },
      data: { ...rest, ...(date !== undefined ? { date: fromISODate(date) } : {}) },
    });
    return count === 0 ? null : this.get(businessId, id);
  }

  async delete(businessId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.expense.deleteMany({ where: { id, businessId } });
    return count > 0;
  }
}
