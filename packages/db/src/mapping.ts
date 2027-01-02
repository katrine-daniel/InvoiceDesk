import {
  GST_RATES,
  type Expense as CoreExpense,
  type GstRate,
  type Invoice as CoreInvoice,
  type Product as CoreProduct,
  type Quotation as CoreQuotation,
  type RecurringInvoice as CoreRecurringInvoice,
} from '@invoicedesk/shared';
import type {
  CreditNote,
  CreditNoteItem,
  Customer,
  Expense,
  Invoice,
  InvoiceItem,
  Payment,
  Prisma,
  Product,
  Quotation,
  QuotationItem,
  RecurringInvoice,
  RecurringInvoiceItem,
} from './generated/prisma/client';

/** An invoice row loaded with everything @invoicedesk/shared needs. */
export type InvoiceWithDetails = Invoice & {
  customer: Pick<Customer, 'name'>;
  items: Pick<InvoiceItem, 'position' | 'description' | 'quantity' | 'unitPrice' | 'gstRate' | 'discount'>[];
  payments: Pick<Payment, 'date' | 'amount'>[];
  creditNotes: (Pick<CreditNote, 'id' | 'number' | 'date'> & {
    items: Pick<CreditNoteItem, 'position' | 'description' | 'amount' | 'gstRate'>[];
  })[];
};

/** The `include` that loads an invoice in the shape `toCoreInvoice` expects. */
export const invoiceDetails = {
  customer: { select: { name: true } },
  items: { orderBy: { position: 'asc' } },
  payments: { orderBy: { date: 'asc' } },
  creditNotes: {
    orderBy: [{ date: 'asc' }, { number: 'asc' }],
    select: { id: true, number: true, date: true, items: { orderBy: { position: 'asc' } } },
  },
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
    customerId: row.customerId,
    customerName: row.customer.name,
    issueDate: toISODate(row.issueDate),
    dueDate: toISODate(row.dueDate),
    supplyType: row.supplyType,
    state: row.state,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        description: item.description,
        quantity: item.quantity.toNumber(),
        unitPrice: item.unitPrice,
        gstRate: toGstRate(item.gstRate),
        discount: item.discount,
      })),
    payments: row.payments.map((p) => ({ date: toISODate(p.date), amount: p.amount })),
    credits: row.creditNotes.map((note) => ({
      id: note.id,
      number: note.number,
      date: toISODate(note.date),
      items: [...note.items]
        .sort((a, b) => a.position - b.position)
        .map((item) => ({ description: item.description, amount: item.amount, gstRate: toGstRate(item.gstRate) })),
    })),
  };
}

/** A quotation row loaded with what `toCoreQuotation` needs. */
export type QuotationWithDetails = Quotation & {
  customer: Pick<Customer, 'name'>;
  items: Pick<QuotationItem, 'position' | 'description' | 'quantity' | 'unitPrice' | 'gstRate' | 'discount'>[];
};

/** The `include` that loads a quotation in the shape `toCoreQuotation` expects. */
export const quotationDetails = {
  customer: { select: { name: true } },
  items: { orderBy: { position: 'asc' } },
} satisfies Prisma.QuotationInclude;

/** Converts a database quotation into the plain shape used by the quotation rules. */
export function toCoreQuotation(row: QuotationWithDetails): CoreQuotation {
  return {
    id: row.id,
    number: row.number,
    customerId: row.customerId,
    customerName: row.customer.name,
    issueDate: toISODate(row.issueDate),
    validUntil: toISODate(row.validUntil),
    supplyType: row.supplyType,
    state: row.state,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        description: item.description,
        quantity: item.quantity.toNumber(),
        unitPrice: item.unitPrice,
        gstRate: toGstRate(item.gstRate),
        discount: item.discount,
      })),
    invoiceId: row.invoiceId,
  };
}

/** A recurring invoice row loaded with what `toCoreRecurringInvoice` needs. */
export type RecurringInvoiceWithDetails = RecurringInvoice & {
  customer: Pick<Customer, 'name'>;
  items: Pick<RecurringInvoiceItem, 'position' | 'description' | 'quantity' | 'unitPrice' | 'gstRate' | 'discount'>[];
};

/** The `include` that loads a recurring invoice in the shape `toCoreRecurringInvoice` expects. */
export const recurringInvoiceDetails = {
  customer: { select: { name: true } },
  items: { orderBy: { position: 'asc' } },
} satisfies Prisma.RecurringInvoiceInclude;

/** Converts a database recurring invoice into the plain shape used by the schedule rules. */
export function toCoreRecurringInvoice(row: RecurringInvoiceWithDetails): CoreRecurringInvoice {
  return {
    id: row.id,
    customerId: row.customerId,
    customerName: row.customer.name,
    frequency: row.frequency,
    startDate: toISODate(row.startDate),
    endDate: row.endDate ? toISODate(row.endDate) : null,
    dueInDays: row.dueInDays,
    supplyType: row.supplyType,
    paused: row.paused,
    nextDate: row.nextDate ? toISODate(row.nextDate) : null,
    lastDate: row.lastDate ? toISODate(row.lastDate) : null,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        description: item.description,
        quantity: item.quantity.toNumber(),
        unitPrice: item.unitPrice,
        gstRate: toGstRate(item.gstRate),
        discount: item.discount,
      })),
  };
}

/** The product columns `toCoreProduct` reads. */
export const productFields = {
  id: true,
  name: true,
  kind: true,
  code: true,
  unit: true,
  unitPrice: true,
  gstRate: true,
} satisfies Prisma.ProductSelect;

/** Converts a database product into the catalogue's plain shape. */
export function toCoreProduct(row: Pick<Product, keyof typeof productFields>): CoreProduct {
  return { ...row, gstRate: toGstRate(row.gstRate) };
}

/** The expense columns `toCoreExpense` reads. */
export const expenseFields = {
  id: true,
  date: true,
  category: true,
  amount: true,
  method: true,
  payee: true,
  description: true,
} satisfies Prisma.ExpenseSelect;

/** Converts a database expense into the plain shape used by the expense rules. */
export function toCoreExpense(row: Pick<Expense, keyof typeof expenseFields>): CoreExpense {
  return { ...row, date: toISODate(row.date) };
}
