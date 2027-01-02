import {
  addDays,
  dueOccurrences,
  itemViews,
  nextOccurrence,
  queryRecurringViews,
  recurringActionProblem,
  recurringView,
  supplyTypeFor,
  upcomingInvoices,
  type CreateRecurringInput,
  type GstRate,
  type InvoiceItemInput,
  type ISODate,
  type ListRecurringQuery,
  type Page,
  type RecurringAction,
  type RecurringInvoiceDetail,
  type RecurringInvoiceView,
  type RecurringSchedule,
  type UpdateRecurringInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CUSTOMER_STORE, type CustomerStore } from '../customers/customer-store';
import { RECURRING_STORE, type RecurringData, type RecurringStore } from './recurring-store';

const NOT_FOUND = 'Recurring invoice not found';

function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Some fields are not valid',
    errors: { [field]: message },
  });
}

function toItems(items: InvoiceItemInput[]): RecurringData['items'] {
  return items.map((item) => ({ ...item, gstRate: item.gstRate as GstRate }));
}

/** What one run of every due schedule wrote. */
export interface RecurringRunSummary {
  schedules: number;
  invoices: number;
  failed: number;
}

/**
 * Recurring invoice rules on top of the store: which customer and place of supply, the next date after every
 * change, pausing, and writing the due drafts. Every call but `runAll` is scoped to one business.
 */
@Injectable()
export class RecurringService {
  private readonly logger = new Logger('RecurringInvoices');

  constructor(
    @Inject(RECURRING_STORE) private readonly store: RecurringStore,
    @Inject(CUSTOMER_STORE) private readonly customers: CustomerStore,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
  ) {}

  async list(businessId: string, query: ListRecurringQuery): Promise<Page<RecurringInvoiceView>> {
    const schedules = await this.store.list(businessId, { search: query.search });
    return queryRecurringViews(schedules.map(recurringView), query);
  }

  async get(businessId: string, id: string): Promise<RecurringInvoiceDetail> {
    const stored = await this.store.get(businessId, id);
    if (!stored) throw new NotFoundException(NOT_FOUND);
    const { recurring, customer, notes, invoices } = stored;
    return {
      ...recurringView(recurring),
      customer,
      supplyType: recurring.supplyType,
      notes,
      items: itemViews(recurring.items, recurring.supplyType),
      upcoming: recurring.paused ? [] : upcomingInvoices(recurring),
      invoices,
    };
  }

  async create(businessId: string, input: CreateRecurringInput): Promise<RecurringInvoiceDetail> {
    const schedule: RecurringSchedule = {
      frequency: input.frequency,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
    };
    const id = await this.store.create(businessId, {
      customerId: input.customerId,
      ...schedule,
      dueInDays: input.dueInDays,
      supplyType: await this.supplyType(businessId, input.customerId),
      notes: input.notes ?? null,
      items: toItems(input.items),
      nextDate: nextOccurrence(schedule, null),
    });
    return this.get(businessId, id);
  }

  /**
   * Changes a schedule. The next date is worked out again from the new schedule, after the latest draft
   * already written, so dates that already have an invoice are never written again.
   */
  async update(businessId: string, id: string, patch: UpdateRecurringInput): Promise<RecurringInvoiceDetail> {
    const current = await this.store.get(businessId, id);
    if (!current) throw new NotFoundException(NOT_FOUND);
    const { recurring } = current;
    const schedule: RecurringSchedule = {
      frequency: patch.frequency ?? recurring.frequency,
      startDate: patch.startDate ?? recurring.startDate,
      endDate: patch.endDate !== undefined ? patch.endDate : recurring.endDate,
    };
    if (schedule.endDate !== null && schedule.endDate < schedule.startDate)
      throw fieldError('endDate', 'The schedule cannot end before it starts');
    const customerId = patch.customerId ?? recurring.customerId;

    const changed = await this.store.update(businessId, id, recurring.lastDate, {
      ...(patch.customerId !== undefined ? { customerId: patch.customerId } : {}),
      ...(patch.dueInDays !== undefined ? { dueInDays: patch.dueInDays } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.items !== undefined ? { items: toItems(patch.items) } : {}),
      ...schedule,
      supplyType: await this.supplyType(businessId, customerId),
      nextDate: this.resumeDate(schedule, recurring.lastDate),
    });
    if (!changed) throw new ConflictException('The schedule ran in the meantime; reload it and try again');
    return this.get(businessId, id);
  }

  async pause(businessId: string, id: string): Promise<RecurringInvoiceDetail> {
    const { recurring } = await this.stored(businessId, id);
    this.check(recurring, 'pause');
    if (!(await this.store.setPaused(businessId, id, true, recurring.nextDate)))
      throw new ConflictException('This schedule is already paused');
    return this.get(businessId, id);
  }

  /** Resumes from today: dates that passed while paused are skipped, not written late. */
  async resume(businessId: string, id: string, today: ISODate): Promise<RecurringInvoiceDetail> {
    const { recurring } = await this.stored(businessId, id);
    this.check(recurring, 'resume');
    const nextDate = this.resumeDate(recurring, recurring.lastDate, addDays(today, -1));
    if (!(await this.store.setPaused(businessId, id, false, nextDate)))
      throw new ConflictException('This schedule is not paused');
    return this.get(businessId, id);
  }

  async delete(businessId: string, id: string): Promise<void> {
    if (!(await this.store.delete(businessId, id))) throw new NotFoundException(NOT_FOUND);
  }

  /**
   * Writes a draft for every schedule date due by today (at most a run's worth), each dated that day and due
   * `dueInDays` later, and moves the schedule on. Returns the new invoice ids, oldest first.
   */
  async generate(businessId: string, id: string, today: ISODate): Promise<{ invoiceIds: string[] }> {
    const { recurring, notes } = await this.stored(businessId, id);
    this.check(recurring, 'generate');
    const dates = dueOccurrences(recurring, recurring.nextDate, today);
    const lastDate = dates.at(-1);
    if (!recurring.nextDate || !lastDate) return { invoiceIds: [] };
    // Worked out again: the customer or the business may have moved state since the schedule was written.
    const supplyType = await this.supplyType(businessId, recurring.customerId);
    const invoiceIds = await this.store.generate(
      businessId,
      id,
      recurring.nextDate,
      dates.map((date) => ({
        customerId: recurring.customerId,
        issueDate: date,
        dueDate: addDays(date, recurring.dueInDays),
        supplyType,
        notes,
        items: recurring.items.map((item) => ({ ...item, discount: item.discount ?? 0 })),
        recurring: { recurringInvoiceId: id, date },
      })),
      { nextDate: nextOccurrence(recurring, lastDate), lastDate },
    );
    if (!invoiceIds) throw new ConflictException('The schedule changed in the meantime; reload it and try again');
    return { invoiceIds };
  }

  /** Runs every due schedule of one business. */
  async generateDue(businessId: string, today: ISODate): Promise<{ schedules: number; invoiceIds: string[] }> {
    const due = (await this.store.list(businessId)).filter(
      (r) => !r.paused && r.nextDate !== null && r.nextDate <= today,
    );
    const invoiceIds: string[] = [];
    for (const r of due) invoiceIds.push(...(await this.generate(businessId, r.id, today)).invoiceIds);
    return { schedules: due.length, invoiceIds };
  }

  /** Runs every due schedule of every business, for the daily jobs. One failing schedule does not stop the rest. */
  async runAll(today: ISODate): Promise<RecurringRunSummary> {
    const summary: RecurringRunSummary = { schedules: 0, invoices: 0, failed: 0 };
    for (const { businessId, id } of await this.store.listDue(today)) {
      try {
        summary.invoices += (await this.generate(businessId, id, today)).invoiceIds.length;
        summary.schedules += 1;
      } catch (error) {
        summary.failed += 1;
        this.logger.warn(`Recurring invoice ${id} failed: ${String(error)}`);
      }
    }
    return summary;
  }

  /** The next date of `schedule` after the latest draft and, when given, after `notBefore`. */
  private resumeDate(schedule: RecurringSchedule, lastDate: ISODate | null, notBefore?: ISODate): ISODate | null {
    const after =
      [lastDate, notBefore ?? null]
        .filter((d): d is ISODate => d !== null)
        .sort()
        .at(-1) ?? null;
    return nextOccurrence(schedule, after);
  }

  private async stored(businessId: string, id: string) {
    const stored = await this.store.get(businessId, id);
    if (!stored) throw new NotFoundException(NOT_FOUND);
    return stored;
  }

  private check(recurring: { paused: boolean; nextDate: ISODate | null }, action: RecurringAction): void {
    const problem = recurringActionProblem(recurring, action);
    if (problem) throw new ConflictException(problem);
  }

  /** CGST + SGST for a customer in the business's state, IGST otherwise. The customer must be the business's. */
  private async supplyType(businessId: string, customerId: string) {
    const [customer, business] = await Promise.all([
      this.customers.get(businessId, customerId),
      this.accounts.getBusiness(businessId),
    ]);
    if (!customer) throw fieldError('customerId', 'Choose one of your customers');
    if (!business) throw new NotFoundException('Business not found');
    return supplyTypeFor(business.stateCode, customer.stateCode);
  }
}
