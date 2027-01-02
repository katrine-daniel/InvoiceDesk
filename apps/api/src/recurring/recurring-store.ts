import {
  fromISODate,
  recurringInvoiceDetails,
  toCoreRecurringInvoice,
  toISODate,
  type Prisma,
  type PrismaClient,
} from '@invoicedesk/db';
import type {
  CustomerRecord,
  InvoiceItem,
  ISODate,
  RecurringFrequency,
  RecurringInvoice,
  RecurringInvoiceRun,
  SupplyType,
} from '@invoicedesk/shared';
import { customerFields } from '../customers/customer-store';
import { insertDraftInvoice, itemRows, type InvoiceData } from '../invoices/invoice-store';

/** A schedule with what its page shows beyond the rules' shape. */
export interface StoredRecurring {
  recurring: RecurringInvoice;
  customer: CustomerRecord;
  notes: string | null;
  /** The invoices it wrote, newest first. */
  invoices: RecurringInvoiceRun[];
}

export interface RecurringData {
  customerId: string;
  frequency: RecurringFrequency;
  startDate: ISODate;
  endDate: ISODate | null;
  dueInDays: number;
  supplyType: SupplyType;
  notes: string | null;
  items: Required<InvoiceItem>[];
  nextDate: ISODate | null;
}

/** Where a schedule stands after a run: the dates it moves on to. */
export interface RecurringProgress {
  nextDate: ISODate | null;
  lastDate: ISODate;
}

/**
 * Recurring invoices of one business. Every method but `listDue` takes the business id, so one business never
 * sees or changes another's schedules. Tests use an in-memory version.
 */
export interface RecurringStore {
  list(businessId: string, filter?: { search?: string }): Promise<RecurringInvoice[]>;
  get(businessId: string, id: string): Promise<StoredRecurring | null>;
  create(businessId: string, data: RecurringData): Promise<string>;
  /**
   * Changes a schedule (`items` replaces all items) if its last run is still `lastDate`, so an edit worked out
   * before a run does not move the schedule back. False when there is no such schedule or it ran meanwhile.
   */
  update(businessId: string, id: string, lastDate: ISODate | null, data: Partial<RecurringData>): Promise<boolean>;
  /** Pauses or resumes, with the next date to use. False when it is already in that state. */
  setPaused(businessId: string, id: string, paused: boolean, nextDate: ISODate | null): Promise<boolean>;
  delete(businessId: string, id: string): Promise<boolean>;
  /** Every business's schedules that are not paused and have a date due by `today`. */
  listDue(today: ISODate): Promise<{ businessId: string; id: string }[]>;
  /**
   * Writes the drafts and moves the schedule to `progress`, in one transaction and only if the schedule is not
   * paused and its next date is still `expectedNext`. Returns the new invoice ids, or null when another run (or
   * a pause) got there first, so a schedule date never becomes two invoices.
   */
  generate(
    businessId: string,
    id: string,
    expectedNext: ISODate,
    drafts: InvoiceData[],
    progress: RecurringProgress,
  ): Promise<string[] | null>;
}

export const RECURRING_STORE = Symbol('RECURRING_STORE');

const optionalDate = (date: ISODate | null) => (date === null ? null : fromISODate(date));

/** Reads and writes a business's recurring invoices in PostgreSQL. */
export class PrismaRecurringStore implements RecurringStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, filter: { search?: string } = {}): Promise<RecurringInvoice[]> {
    const rows = await this.prisma.recurringInvoice.findMany({
      where: {
        businessId,
        ...(filter.search ? { customer: { name: { contains: filter.search, mode: 'insensitive' } } } : {}),
      },
      include: recurringInvoiceDetails,
      orderBy: [{ nextDate: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toCoreRecurringInvoice);
  }

  async get(businessId: string, id: string): Promise<StoredRecurring | null> {
    const row = await this.prisma.recurringInvoice.findFirst({
      where: { id, businessId },
      include: {
        ...recurringInvoiceDetails,
        customer: { select: customerFields },
        invoices: {
          select: { id: true, number: true, issueDate: true, state: true },
          orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
        },
      },
    });
    if (!row) return null;
    return {
      recurring: toCoreRecurringInvoice(row),
      customer: row.customer,
      notes: row.notes,
      invoices: row.invoices.map((i) => ({ ...i, issueDate: toISODate(i.issueDate) })),
    };
  }

  async create(businessId: string, data: RecurringData): Promise<string> {
    const created = await this.prisma.recurringInvoice.create({
      data: {
        businessId,
        customerId: data.customerId,
        frequency: data.frequency,
        startDate: fromISODate(data.startDate),
        endDate: optionalDate(data.endDate),
        dueInDays: data.dueInDays,
        supplyType: data.supplyType,
        notes: data.notes,
        nextDate: optionalDate(data.nextDate),
        items: { create: itemRows(data.items) },
      },
      select: { id: true },
    });
    return created.id;
  }

  update(businessId: string, id: string, lastDate: ISODate | null, data: Partial<RecurringData>): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const patch: Prisma.RecurringInvoiceUncheckedUpdateManyInput = {
        ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
        ...(data.frequency !== undefined ? { frequency: data.frequency } : {}),
        ...(data.startDate !== undefined ? { startDate: fromISODate(data.startDate) } : {}),
        ...(data.endDate !== undefined ? { endDate: optionalDate(data.endDate) } : {}),
        ...(data.dueInDays !== undefined ? { dueInDays: data.dueInDays } : {}),
        ...(data.supplyType !== undefined ? { supplyType: data.supplyType } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.nextDate !== undefined ? { nextDate: optionalDate(data.nextDate) } : {}),
        updatedAt: new Date(),
      };
      const { count } = await tx.recurringInvoice.updateMany({
        where: { id, businessId, lastDate: optionalDate(lastDate) },
        data: patch,
      });
      if (count === 0) return false;
      if (data.items) {
        await tx.recurringInvoiceItem.deleteMany({ where: { recurringInvoiceId: id } });
        await tx.recurringInvoiceItem.createMany({
          data: itemRows(data.items).map((row) => ({ ...row, recurringInvoiceId: id })),
        });
      }
      return true;
    });
  }

  async setPaused(businessId: string, id: string, paused: boolean, nextDate: ISODate | null): Promise<boolean> {
    const { count } = await this.prisma.recurringInvoice.updateMany({
      where: { id, businessId, paused: !paused },
      data: { paused, nextDate: optionalDate(nextDate) },
    });
    return count > 0;
  }

  async delete(businessId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.recurringInvoice.deleteMany({ where: { id, businessId } });
    return count > 0;
  }

  async listDue(today: ISODate): Promise<{ businessId: string; id: string }[]> {
    return this.prisma.recurringInvoice.findMany({
      where: { paused: false, nextDate: { lte: fromISODate(today) } },
      select: { businessId: true, id: true },
      orderBy: { nextDate: 'asc' },
    });
  }

  generate(
    businessId: string,
    id: string,
    expectedNext: ISODate,
    drafts: InvoiceData[],
    progress: RecurringProgress,
  ): Promise<string[] | null> {
    return this.prisma.$transaction(async (tx) => {
      // Checked and moved in one statement: of two runs at once, only the first still finds `expectedNext`.
      const { count } = await tx.recurringInvoice.updateMany({
        where: { id, businessId, paused: false, nextDate: fromISODate(expectedNext) },
        data: { nextDate: optionalDate(progress.nextDate), lastDate: fromISODate(progress.lastDate) },
      });
      if (count === 0) return null;
      const ids: string[] = [];
      for (const draft of drafts) ids.push(await insertDraftInvoice(tx, businessId, draft));
      return ids;
    });
  }
}
