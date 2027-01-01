import { fromISODate, quotationDetails, toCoreQuotation, type Prisma, type PrismaClient } from '@invoicedesk/db';
import {
  formatQuotationNumber,
  type CustomerRecord,
  type InvoiceItem,
  type ISODate,
  type Quotation,
  type QuotationState,
  type SupplyType,
} from '@invoicedesk/shared';
import { customerFields } from '../customers/customer-store';
import { insertDraftInvoice, itemRows, type InvoiceData } from '../invoices/invoice-store';

/** A quotation with what its page shows beyond the rules' shape. */
export interface StoredQuotation {
  quotation: Quotation;
  customer: CustomerRecord;
  notes: string | null;
  invoiceNumber: string | null;
}

export interface QuotationData {
  customerId: string;
  issueDate: ISODate;
  validUntil: ISODate;
  supplyType: SupplyType;
  notes: string | null;
  items: Required<InvoiceItem>[];
}

/**
 * Quotations of one business. Every method takes the business id, so one business never sees or changes
 * another's quotations. Tests use an in-memory version.
 */
export interface QuotationStore {
  list(businessId: string, filter?: { search?: string }): Promise<Quotation[]>;
  get(businessId: string, id: string): Promise<StoredQuotation | null>;
  /** Stores a draft under the business's next quotation number, taken in the same transaction. Returns the id. */
  create(businessId: string, data: QuotationData): Promise<string>;
  /** Changes a draft (`items` replaces all items). False when there is no such draft. */
  updateDraft(businessId: string, id: string, data: Partial<QuotationData>): Promise<boolean>;
  /** Moves the quotation to `to` only if it is in one of `from`; false otherwise (checked and set atomically). */
  changeState(businessId: string, id: string, from: readonly QuotationState[], to: QuotationState): Promise<boolean>;
  deleteDraft(businessId: string, id: string): Promise<boolean>;
  /**
   * Marks the quotation converted if it is in one of `from`, and in the same transaction creates the draft
   * invoice `invoice` describes, linked to it. Returns the invoice id, or null when the quotation was not in
   * one of `from` (so a quotation is never converted twice).
   */
  convert(
    businessId: string,
    id: string,
    from: readonly QuotationState[],
    invoice: (quotation: Quotation) => InvoiceData,
  ): Promise<string | null>;
}

export const QUOTATION_STORE = Symbol('QUOTATION_STORE');

/** Reads and writes a business's quotations in PostgreSQL. */
export class PrismaQuotationStore implements QuotationStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, filter: { search?: string } = {}): Promise<Quotation[]> {
    const contains = filter.search ? { contains: filter.search, mode: 'insensitive' as const } : undefined;
    const rows = await this.prisma.quotation.findMany({
      where: { businessId, ...(contains ? { OR: [{ number: contains }, { customer: { name: contains } }] } : {}) },
      include: quotationDetails,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
    });
    return rows.map(toCoreQuotation);
  }

  async get(businessId: string, id: string): Promise<StoredQuotation | null> {
    const row = await this.prisma.quotation.findFirst({
      where: { id, businessId },
      include: {
        ...quotationDetails,
        customer: { select: customerFields },
        invoice: { select: { number: true } },
      },
    });
    if (!row) return null;
    return {
      quotation: toCoreQuotation(row),
      customer: row.customer,
      notes: row.notes,
      invoiceNumber: row.invoice?.number ?? null,
    };
  }

  create(businessId: string, data: QuotationData): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      // The UPDATE locks the business row, so two quotations created at once never share a number.
      const business = await tx.business.update({
        where: { id: businessId },
        data: { nextQuotationNumber: { increment: 1 } },
        select: { nextQuotationNumber: true },
      });
      const created = await tx.quotation.create({
        data: {
          businessId,
          customerId: data.customerId,
          number: formatQuotationNumber(business.nextQuotationNumber - 1),
          issueDate: fromISODate(data.issueDate),
          validUntil: fromISODate(data.validUntil),
          supplyType: data.supplyType,
          notes: data.notes,
          items: { create: itemRows(data.items) },
        },
        select: { id: true },
      });
      return created.id;
    });
  }

  updateDraft(businessId: string, id: string, data: Partial<QuotationData>): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const patch: Prisma.QuotationUpdateManyMutationInput = {
        ...(data.issueDate !== undefined ? { issueDate: fromISODate(data.issueDate) } : {}),
        ...(data.validUntil !== undefined ? { validUntil: fromISODate(data.validUntil) } : {}),
        ...(data.supplyType !== undefined ? { supplyType: data.supplyType } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        updatedAt: new Date(),
      };
      // The state is part of the filter: a quotation sent in the meantime is not changed.
      const { count } = await tx.quotation.updateMany({
        where: { id, businessId, state: 'draft' },
        data: { ...patch, ...(data.customerId !== undefined ? { customerId: data.customerId } : {}) },
      });
      if (count === 0) return false;
      if (data.items) {
        await tx.quotationItem.deleteMany({ where: { quotationId: id } });
        await tx.quotationItem.createMany({
          data: itemRows(data.items).map((row) => ({ ...row, quotationId: id })),
        });
      }
      return true;
    });
  }

  async changeState(
    businessId: string,
    id: string,
    from: readonly QuotationState[],
    to: QuotationState,
  ): Promise<boolean> {
    const { count } = await this.prisma.quotation.updateMany({
      where: { id, businessId, state: { in: [...from] } },
      data: { state: to },
    });
    return count > 0;
  }

  async deleteDraft(businessId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.quotation.deleteMany({ where: { id, businessId, state: 'draft' } });
    return count > 0;
  }

  convert(
    businessId: string,
    id: string,
    from: readonly QuotationState[],
    invoice: (quotation: Quotation) => InvoiceData,
  ): Promise<string | null> {
    return this.prisma.$transaction(async (tx) => {
      // Checked and set in one statement: of two conversions at once, only the first finds the old state.
      const { count } = await tx.quotation.updateMany({
        where: { id, businessId, state: { in: [...from] } },
        data: { state: 'converted' },
      });
      if (count === 0) return null;
      const row = await tx.quotation.findUniqueOrThrow({ where: { id }, include: quotationDetails });
      const invoiceId = await insertDraftInvoice(tx, businessId, invoice(toCoreQuotation(row)));
      await tx.quotation.update({ where: { id }, data: { invoiceId } });
      return invoiceId;
    });
  }
}
