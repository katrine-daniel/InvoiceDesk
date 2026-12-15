import {
  invoiceView,
  summarize,
  type InvoiceStatus,
  type InvoiceSummary,
  type InvoiceView,
  type ISODate,
} from '@invoicedesk/shared';
import { Inject, Injectable } from '@nestjs/common';
import { INVOICE_SOURCE, type InvoiceSource } from './invoice-source';

@Injectable()
export class InvoicesService {
  constructor(@Inject(INVOICE_SOURCE) private readonly source: InvoiceSource) {}

  async list(businessId: string, today: ISODate, status?: InvoiceStatus): Promise<InvoiceView[]> {
    const views = (await this.source.listInvoices(businessId)).map((invoice) => invoiceView(invoice, today));
    return status ? views.filter((v) => v.status === status) : views;
  }

  async summary(businessId: string, today: ISODate): Promise<InvoiceSummary> {
    return summarize(await this.source.listInvoices(businessId), today);
  }
}
