import type { Invoice } from '@invoicedesk/shared';
import { invoiceDetails, toCoreInvoice, type PrismaClient } from '@invoicedesk/db';

/**
 * Where invoices come from. Every call is scoped to one business, so one business never sees another's
 * invoices. The API depends on this interface, so tests can swap in plain data.
 */
export interface InvoiceSource {
  listInvoices(businessId: string): Promise<Invoice[]>;
}

export const INVOICE_SOURCE = Symbol('INVOICE_SOURCE');

/** Reads a business's invoices from PostgreSQL, newest first. */
export class PrismaInvoiceSource implements InvoiceSource {
  constructor(private readonly prisma: PrismaClient) {}

  async listInvoices(businessId: string): Promise<Invoice[]> {
    const rows = await this.prisma.invoice.findMany({
      where: { businessId },
      include: invoiceDetails,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
    });
    return rows.map(toCoreInvoice);
  }
}
