import {
  addDays,
  CONVERTED_INVOICE_DUE_DAYS,
  itemViews,
  QUOTATION_ACTIONS,
  quotationActionProblem,
  quotationView,
  queryQuotationViews,
  supplyTypeFor,
  type CreateQuotationInput,
  type GstRate,
  type InvoiceItemInput,
  type ISODate,
  type ListQuotationsQuery,
  type Page,
  type QuotationAction,
  type QuotationDetail,
  type QuotationState,
  type QuotationView,
  type UpdateQuotationInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CUSTOMER_STORE, type CustomerStore } from '../customers/customer-store';
import { QUOTATION_STORE, type QuotationData, type QuotationStore } from './quotation-store';

const NOT_FOUND = 'Quotation not found';

function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Some fields are not valid',
    errors: { [field]: message },
  });
}

function toItems(items: InvoiceItemInput[]): QuotationData['items'] {
  return items.map((item) => ({ ...item, gstRate: item.gstRate as GstRate }));
}

/** The states each customer answer moves a sent quotation to. */
const TRANSITIONS: Record<'send' | 'accept' | 'decline', QuotationState> = {
  send: 'sent',
  accept: 'accepted',
  decline: 'declined',
};

/**
 * Quotation rules on top of the store: which customer and place of supply, what may happen in which state, and
 * converting into a draft invoice. Every call is scoped to the signed-in user's business.
 */
@Injectable()
export class QuotationsService {
  constructor(
    @Inject(QUOTATION_STORE) private readonly store: QuotationStore,
    @Inject(CUSTOMER_STORE) private readonly customers: CustomerStore,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
  ) {}

  async list(businessId: string, today: ISODate, query: ListQuotationsQuery): Promise<Page<QuotationView>> {
    const quotations = await this.store.list(businessId, { search: query.search });
    // Expired depends on today, so the status filter runs after the views are worked out.
    return queryQuotationViews(
      quotations.map((q) => quotationView(q, today)),
      query,
    );
  }

  async get(businessId: string, id: string, today: ISODate): Promise<QuotationDetail> {
    const stored = await this.store.get(businessId, id);
    if (!stored) throw new NotFoundException(NOT_FOUND);
    const { quotation, customer, notes, invoiceNumber } = stored;
    return {
      ...quotationView(quotation, today),
      customer,
      supplyType: quotation.supplyType,
      notes,
      items: itemViews(quotation.items, quotation.supplyType),
      invoiceNumber,
    };
  }

  async create(businessId: string, input: CreateQuotationInput, today: ISODate): Promise<QuotationDetail> {
    const id = await this.store.create(businessId, {
      customerId: input.customerId,
      issueDate: input.issueDate,
      validUntil: input.validUntil,
      supplyType: await this.supplyType(businessId, input.customerId),
      notes: input.notes ?? null,
      items: toItems(input.items),
    });
    return this.get(businessId, id, today);
  }

  async update(businessId: string, id: string, patch: UpdateQuotationInput, today: ISODate): Promise<QuotationDetail> {
    const current = await this.get(businessId, id, today);
    const problem = quotationActionProblem(current, 'edit', today);
    if (problem) throw new ConflictException(problem);
    const issueDate = patch.issueDate ?? current.issueDate;
    const validUntil = patch.validUntil ?? current.validUntil;
    if (validUntil < issueDate) throw fieldError('validUntil', 'The quotation cannot expire before its date');
    const customerId = patch.customerId ?? current.customer.id;

    const changed = await this.store.updateDraft(businessId, id, {
      ...(patch.customerId !== undefined ? { customerId: patch.customerId } : {}),
      ...(patch.issueDate !== undefined ? { issueDate: patch.issueDate } : {}),
      ...(patch.validUntil !== undefined ? { validUntil: patch.validUntil } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.items !== undefined ? { items: toItems(patch.items) } : {}),
      supplyType: await this.supplyType(businessId, customerId),
    });
    if (!changed) throw new ConflictException('This quotation is no longer a draft');
    return this.get(businessId, id, today);
  }

  /** Draft → sent, sent → accepted or declined. */
  async transition(
    businessId: string,
    id: string,
    action: 'send' | 'accept' | 'decline',
    today: ISODate,
  ): Promise<QuotationDetail> {
    const current = await this.get(businessId, id, today);
    this.check(current, action, today);
    if (!(await this.store.changeState(businessId, id, QUOTATION_ACTIONS[action], TRANSITIONS[action]))) {
      throw new ConflictException('The quotation changed in the meantime; reload it and try again');
    }
    return this.get(businessId, id, today);
  }

  /**
   * Makes a draft invoice with the quotation's customer, items and notes, dated today and due in
   * CONVERTED_INVOICE_DUE_DAYS days, and marks the quotation converted. Returns the new invoice's id.
   */
  async convert(businessId: string, id: string, today: ISODate): Promise<{ invoiceId: string }> {
    const current = await this.get(businessId, id, today);
    this.check(current, 'convert', today);
    // Worked out again: the customer or the business may have moved state since the quotation was written.
    const supplyType = await this.supplyType(businessId, current.customer.id);
    const invoiceId = await this.store.convert(businessId, id, QUOTATION_ACTIONS.convert, (quotation) => ({
      customerId: quotation.customerId,
      issueDate: today,
      dueDate: addDays(today, CONVERTED_INVOICE_DUE_DAYS),
      supplyType,
      notes: [`From quotation ${quotation.number}.`, current.notes].filter(Boolean).join('\n'),
      items: quotation.items.map((item) => ({ ...item, discount: item.discount ?? 0 })),
    }));
    if (!invoiceId) throw new ConflictException('This quotation was already converted into an invoice');
    return { invoiceId };
  }

  async delete(businessId: string, id: string, today: ISODate): Promise<void> {
    const current = await this.get(businessId, id, today);
    this.check(current, 'delete', today);
    if (!(await this.store.deleteDraft(businessId, id))) {
      throw new ConflictException('This quotation is no longer a draft');
    }
  }

  private check(current: QuotationDetail, action: QuotationAction, today: ISODate): void {
    const problem = quotationActionProblem(current, action, today);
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
