import type { Invoice } from '@invoicedesk/shared';
import { invoiceDetails, toCoreInvoice, type PrismaClient } from '@invoicedesk/db';

/** Where invoices come from. The API depends on this, so tests can swap in plain data. */
export interface InvoiceSource {
  listInvoices(): Promise<Invoice[]>;
}

export const INVOICE_SOURCE = Symbol('INVOICE_SOURCE');
export const PRISMA = Symbol('PRISMA');

/** Reads invoices from PostgreSQL, newest first. */
export class PrismaInvoiceSource implements InvoiceSource {
  constructor(private readonly prisma: PrismaClient) {}

  async listInvoices(): Promise<Invoice[]> {
    const rows = await this.prisma.invoice.findMany({
      include: invoiceDetails,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
    });
    return rows.map(toCoreInvoice);
  }
}
