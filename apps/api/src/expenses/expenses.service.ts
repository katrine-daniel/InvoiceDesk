import {
  expenseDateProblem,
  todayIn,
  type CreateExpenseInput,
  type Expense,
  type ExpensePage,
  type ListExpensesQuery,
  type UpdateExpenseInput,
} from '@invoicedesk/shared';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CLOCK, type Clock } from '../auth/auth.service';
import { EXPENSE_STORE, type ExpenseStore } from './expense-store';

const NOT_FOUND = 'Expense not found';

function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Some fields are not valid',
    errors: { [field]: message },
  });
}

/** Expense rules on top of the store: no dates in the future, and not-found handling. */
@Injectable()
export class ExpensesService {
  constructor(
    @Inject(EXPENSE_STORE) private readonly store: ExpenseStore,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  list(businessId: string, query: ListExpensesQuery): Promise<ExpensePage> {
    return this.store.list(businessId, query);
  }

  async get(businessId: string, id: string): Promise<Expense> {
    const expense = await this.store.get(businessId, id);
    if (!expense) throw new NotFoundException(NOT_FOUND);
    return expense;
  }

  create(businessId: string, input: CreateExpenseInput): Promise<Expense> {
    this.checkDate(input.date);
    return this.store.create(businessId, {
      date: input.date,
      category: input.category,
      amount: input.amount,
      method: input.method,
      payee: input.payee ?? null,
      description: input.description ?? null,
    });
  }

  async update(businessId: string, id: string, patch: UpdateExpenseInput): Promise<Expense> {
    if (patch.date !== undefined) this.checkDate(patch.date);
    const updated = await this.store.update(businessId, id, patch);
    if (!updated) throw new NotFoundException(NOT_FOUND);
    return updated;
  }

  async delete(businessId: string, id: string): Promise<void> {
    if (!(await this.store.delete(businessId, id))) throw new NotFoundException(NOT_FOUND);
  }

  private checkDate(date: string): void {
    const problem = expenseDateProblem(date, todayIn('Asia/Kolkata', this.now()));
    if (problem) throw fieldError('date', problem);
  }
}
