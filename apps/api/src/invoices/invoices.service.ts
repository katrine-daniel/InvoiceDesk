import {
  amountCredited,
  amountPaid,
  canDo,
  INVOICE_ACTIONS,
  invoiceView,
  itemViews,
  queryInvoiceViews,
  summarize,
  supplyTypeFor,
  type CreateInvoiceInput,
  type GstRate,
  type InvoiceDetail,
  type InvoiceItemInput,
  type InvoiceSummary,
  type InvoiceView,
  type ISODate,
  type ListInvoicesQuery,
  type Page,
  type UpdateInvoiceInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CUSTOMER_STORE, type CustomerStore } from '../customers/customer-store';
import { INVOICE_STORE, type InvoiceData, type InvoiceStore } from './invoice-store';

const NOT_FOUND = 'Invoice not found';

function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Some fields are not valid',
    errors: { [field]: message },
  });
}

function toItems(items: InvoiceItemInput[]): InvoiceData['items'] {
  return items.map((item) => ({ ...item, gstRate: item.gstRate as GstRate }));
}

/**
 * Invoice rules on top of the store: which customer and place of supply, what may change in which state,
 * and the views with totals and status. Every call is scoped to the signed-in user's business.
 */
@Injectable()
export class InvoicesService {
  constructor(
    @Inject(INVOICE_STORE) private readonly store: InvoiceStore,
    @Inject(CUSTOMER_STORE) private readonly customers: CustomerStore,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
  ) {}

  async list(businessId: string, today: ISODate, query: ListInvoicesQuery): Promise<Page<InvoiceView>> {
    const invoices = await this.store.listInvoices(businessId, {
      customerId: query.customerId,
      from: query.from,
      to: query.to,
      search: query.search,
    });
    // Status depends on today and on payments, so it is filtered after the views are worked out.
    return queryInvoiceViews(
      invoices.map((invoice) => invoiceView(invoice, today)),
      query,
    );
  }

  async summary(businessId: string, today: ISODate): Promise<InvoiceSummary> {
    return summarize(await this.store.listInvoices(businessId), today);
  }

  async get(businessId: string, id: string, today: ISODate): Promise<InvoiceDetail> {
    const stored = await this.store.getInvoice(businessId, id);
    if (!stored) throw new NotFoundException(NOT_FOUND);
    const { invoice, customer, notes } = stored;
    return {
      ...invoiceView(invoice, today),
      customerId: customer.id,
      customer,
      supplyType: invoice.supplyType,
      notes,
      items: itemViews(invoice.items, invoice.supplyType),
      payments: invoice.payments,
      amountPaid: amountPaid(invoice),
      credited: amountCredited(invoice),
    };
  }

  async create(businessId: string, input: CreateInvoiceInput, today: ISODate): Promise<InvoiceDetail> {
    const id = await this.store.createInvoice(businessId, {
      customerId: input.customerId,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      supplyType: await this.supplyType(businessId, input.customerId),
      notes: input.notes ?? null,
      items: toItems(input.items),
    });
    return this.get(businessId, id, today);
  }

  async update(businessId: string, id: string, patch: UpdateInvoiceInput, today: ISODate): Promise<InvoiceDetail> {
    const current = await this.get(businessId, id, today);
    if (!canDo('edit', current.state)) throw new ConflictException(`A ${current.state} invoice cannot be edited`);
    const issueDate = patch.issueDate ?? current.issueDate;
    const dueDate = patch.dueDate ?? current.dueDate;
    if (dueDate < issueDate) throw fieldError('dueDate', 'The due date cannot be before the invoice date');
    const customerId = patch.customerId ?? current.customer.id;

    const changed = await this.store.updateDraft(businessId, id, {
      ...(patch.customerId !== undefined ? { customerId: patch.customerId } : {}),
      ...(patch.issueDate !== undefined ? { issueDate: patch.issueDate } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.items !== undefined ? { items: toItems(patch.items) } : {}),
      // The customer or the business may have moved state since the draft was made: work it out again.
      supplyType: await this.supplyType(businessId, customerId),
    });
    if (!changed) throw new ConflictException('This invoice is no longer a draft');
    return this.get(businessId, id, today);
  }

  /** Draft → sent: the invoice becomes final and is owed. */
  send(businessId: string, id: string, today: ISODate): Promise<InvoiceDetail> {
    return this.transition(businessId, id, 'send', 'sent', today);
  }

  /** Draft or sent → cancelled. An invoice with payments or credit notes against it is not cancelled. */
  async cancel(businessId: string, id: string, today: ISODate): Promise<InvoiceDetail> {
    const current = await this.get(businessId, id, today);
    if (current.amountPaid > 0) {
      throw new ConflictException('This invoice has payments recorded against it, so it cannot be cancelled');
    }
    if (current.credited > 0) {
      throw new ConflictException('This invoice has credit notes issued against it, so it cannot be cancelled');
    }
    return this.transition(businessId, id, 'cancel', 'cancelled', today);
  }

  async delete(businessId: string, id: string, today: ISODate): Promise<void> {
    const current = await this.get(businessId, id, today);
    if (!canDo('delete', current.state)) {
      throw new ConflictException(`Only drafts can be deleted; cancel a ${current.state} invoice instead`);
    }
    if (!(await this.store.deleteDraft(businessId, id)))
      throw new ConflictException('This invoice is no longer a draft');
  }

  private async transition(
    businessId: string,
    id: string,
    action: 'send' | 'cancel',
    to: 'sent' | 'cancelled',
    today: ISODate,
  ): Promise<InvoiceDetail> {
    const current = await this.get(businessId, id, today);
    const from = INVOICE_ACTIONS[action];
    if (!canDo(action, current.state) || !(await this.store.changeState(businessId, id, from, to))) {
      throw new ConflictException(`A ${current.state} invoice cannot be ${to === 'sent' ? 'sent' : 'cancelled'}`);
    }
    return this.get(businessId, id, today);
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
