import { GST_RATES, type GstRate, type Invoice as CoreInvoice } from '@invoicedesk/shared';
import type { Customer, Invoice, InvoiceItem, Payment, Prisma } from './generated/prisma/client';

/** An invoice row loaded with everything @invoicedesk/shared needs. */
export type InvoiceWithDetails = Invoice & {
  customer: Pick<Customer, 'name'>;
  items: Pick<InvoiceItem, 'position' | 'description' | 'quantity' | 'unitPrice' | 'gstRate'>[];
  payments: Pick<Payment, 'date' | 'amount'>[];
};

/** The `include` that loads an invoice in the shape `toCoreInvoice` expects. */
export const invoiceDetails = {
  customer: { select: { name: true } },
  items: { orderBy: { position: 'asc' } },
  payments: { orderBy: { date: 'asc' } },
} satisfies Prisma.InvoiceInclude;

/** A DATE column comes back as midnight UTC; this turns it back into YYYY-MM-DD. */
export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The DATE column value for a YYYY-MM-DD string. */
export function fromISODate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function toGstRate(rate: number): GstRate {
  if (!(GST_RATES as readonly number[]).includes(rate))
    throw new RangeError(`Unsupported GST rate in database: ${rate}%`);
  return rate as GstRate;
}

/** Converts a database invoice into the plain shape used by the invoice rules. */
export function toCoreInvoice(row: InvoiceWithDetails): CoreInvoice {
  return {
    id: row.id,
    number: row.number,
    customerName: row.customer.name,
    issueDate: toISODate(row.issueDate),
    dueDate: toISODate(row.dueDate),
    supplyType: row.supplyType,
    state: row.state,
    lines: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        description: l.description,
        quantity: l.quantity.toNumber(),
        unitPrice: l.unitPrice,
        gstRate: toGstRate(l.gstRate),
      })),
    payments: row.payments.map((p) => ({ date: toISODate(p.date), amount: p.amount })),
  };
}
