import {
  formatInvoiceNumber,
  type CustomerRecord,
  type Invoice,
  type InvoiceItem,
  type InvoiceState,
  type ISODate,
  type SupplyType,
} from '@invoicedesk/shared';
import { fromISODate, invoiceDetails, toCoreInvoice, type Prisma, type PrismaClient } from '@invoicedesk/db';
import { customerFields } from '../customers/customer-store';

/** Narrows the invoices read from the database; status, sorting and pages are worked out afterwards. */
export interface InvoiceFilter {
  customerId?: string;
  /** Invoice date from/to, both inclusive. */
  from?: ISODate;
  to?: ISODate;
  /** Matches the invoice number or the customer name, ignoring case. */
  search?: string;
}

/** An invoice with what its page shows beyond the invoice rules' shape. */
export interface StoredInvoice {
  invoice: Invoice;
  customer: CustomerRecord;
  notes: string | null;
}

export interface InvoiceData {
  customerId: string;
  issueDate: ISODate;
  dueDate: ISODate;
  supplyType: SupplyType;
  notes: string | null;
  items: Required<InvoiceItem>[];
  /** Set on a draft written by a recurring schedule: the schedule and the schedule date it stands for. */
  recurring?: { recurringInvoiceId: string; date: ISODate };
}

/**
 * Invoices of one business. Every method takes the business id, so one business never sees or changes
 * another's invoices. The API depends on this interface, so tests can swap in an in-memory version.
 */
export interface InvoiceStore {
  listInvoices(businessId: string, filter?: InvoiceFilter): Promise<Invoice[]>;
  getInvoice(businessId: string, id: string): Promise<StoredInvoice | null>;
  /**
   * Stores a draft under the business's next invoice number, taken in the same transaction so two invoices
   * created at once never share a number. Returns the new id.
   */
  createInvoice(businessId: string, data: InvoiceData): Promise<string>;
  /** Changes a draft (`items` replaces all items). False when there is no such draft. */
  updateDraft(businessId: string, id: string, data: Partial<InvoiceData>): Promise<boolean>;
  /** Moves the invoice to `to` only if it is in one of `from`; false otherwise (checked and set atomically). */
  changeState(businessId: string, id: string, from: readonly InvoiceState[], to: InvoiceState): Promise<boolean>;
  /** Deletes a draft. False when there is no such draft. */
  deleteDraft(businessId: string, id: string): Promise<boolean>;
}

export const INVOICE_STORE = Symbol('INVOICE_STORE');

export function itemRows(items: Required<InvoiceItem>[]) {
  return items.map((item, i) => ({
    position: i + 1,
    description: item.description,
    quantity: String(item.quantity),
    unitPrice: item.unitPrice,
    gstRate: item.gstRate,
    discount: item.discount,
  }));
}

/**
 * Inserts a draft under the business's next invoice number, inside the caller's transaction (so a quotation
 * can be converted and its invoice created atomically). Returns the new id.
 */
export async function insertDraftInvoice(
  tx: Prisma.TransactionClient,
  businessId: string,
  data: InvoiceData,
): Promise<string> {
  // The UPDATE locks the business row until the transaction ends, so concurrent creates queue here.
  const business = await tx.business.update({
    where: { id: businessId },
    data: { nextInvoiceNumber: { increment: 1 } },
    select: { invoicePrefix: true, nextInvoiceNumber: true },
  });
  let sequence = business.nextInvoiceNumber - 1;
  let number = formatInvoiceNumber(business.invoicePrefix, sequence);
  // A number can already exist if the prefix was changed back to an earlier one: skip ahead past it.
  while (await tx.invoice.findUnique({ where: { businessId_number: { businessId, number } }, select: { id: true } })) {
    sequence += 1;
    number = formatInvoiceNumber(business.invoicePrefix, sequence);
  }
  if (sequence !== business.nextInvoiceNumber - 1) {
    await tx.business.update({ where: { id: businessId }, data: { nextInvoiceNumber: sequence + 1 } });
  }
  const created = await tx.invoice.create({
    data: {
      businessId,
      customerId: data.customerId,
      number,
      issueDate: fromISODate(data.issueDate),
      dueDate: fromISODate(data.dueDate),
      supplyType: data.supplyType,
      state: 'draft',
      notes: data.notes,
      items: { create: itemRows(data.items) },
      ...(data.recurring
        ? {
            recurringInvoiceId: data.recurring.recurringInvoiceId,
            recurringDate: fromISODate(data.recurring.date),
          }
        : {}),
    },
    select: { id: true },
  });
  return created.id;
}

/** Reads and writes a business's invoices in PostgreSQL. */
export class PrismaInvoiceStore implements InvoiceStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listInvoices(businessId: string, filter: InvoiceFilter = {}): Promise<Invoice[]> {
    const contains = filter.search ? { contains: filter.search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.InvoiceWhereInput = {
      businessId,
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
      ...(filter.from || filter.to
        ? {
            issueDate: {
              ...(filter.from ? { gte: fromISODate(filter.from) } : {}),
              ...(filter.to ? { lte: fromISODate(filter.to) } : {}),
            },
          }
        : {}),
      ...(contains ? { OR: [{ number: contains }, { customer: { name: contains } }] } : {}),
    };
    const rows = await this.prisma.invoice.findMany({
      where,
      include: invoiceDetails,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
    });
    return rows.map(toCoreInvoice);
  }

  async getInvoice(businessId: string, id: string): Promise<StoredInvoice | null> {
    const row = await this.prisma.invoice.findFirst({
      where: { id, businessId },
      include: { ...invoiceDetails, customer: { select: customerFields } },
    });
    if (!row) return null;
    return { invoice: toCoreInvoice(row), customer: row.customer, notes: row.notes };
  }

  createInvoice(businessId: string, data: InvoiceData): Promise<string> {
    return this.prisma.$transaction((tx) => insertDraftInvoice(tx, businessId, data));
  }

  updateDraft(businessId: string, id: string, data: Partial<InvoiceData>): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // The state is part of the filter: an invoice sent in the meantime is not changed.
      const { count } = await tx.invoice.updateMany({
        where: { id, businessId, state: 'draft' },
        data: {
          ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
          ...(data.issueDate !== undefined ? { issueDate: fromISODate(data.issueDate) } : {}),
          ...(data.dueDate !== undefined ? { dueDate: fromISODate(data.dueDate) } : {}),
          ...(data.supplyType !== undefined ? { supplyType: data.supplyType } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
          updatedAt: new Date(),
        },
      });
      if (count === 0) return false;
      if (data.items) {
        await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceItem.createMany({ data: itemRows(data.items).map((row) => ({ ...row, invoiceId: id })) });
      }
      return true;
    });
  }

  async changeState(businessId: string, id: string, from: readonly InvoiceState[], to: InvoiceState): Promise<boolean> {
    const { count } = await this.prisma.invoice.updateMany({
      where: { id, businessId, state: { in: [...from] } },
      data: { state: to },
    });
    return count > 0;
  }

  async deleteDraft(businessId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.invoice.deleteMany({ where: { id, businessId, state: 'draft' } });
    return count > 0;
  }
}
