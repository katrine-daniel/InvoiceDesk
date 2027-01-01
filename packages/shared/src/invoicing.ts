import { z } from 'zod';
import { gstinMatchesState, gstinSchema, stateCodeSchema } from './auth';
export { invoicePrefixSchema } from './auth';
import { isValidISODate } from './dates';
import { invoiceTotals, lineTax } from './gst';
import {
  GST_RATES,
  type InvoiceItem,
  type InvoiceStatus,
  type Paise,
  type Payment,
  type SupplyType,
  type TaxBreakdown,
} from './types';
import { INVOICE_STATUSES, type InvoiceView } from './view';

/**
 * Customers and invoices: the request shapes the API accepts (also run by the web app before sending),
 * invoice numbering, and the search/filter/pagination rules shared by the API and the demo data.
 */

// ---------------------------------------------------------------------------------------------------------
// Pagination

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** One page of a longer list. `page` starts at 1. */
export interface Page<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Cuts one page out of a list that is already filtered and sorted. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): Page<T> {
  const total = items.length;
  const start = (page - 1) * pageSize;
  return { data: items.slice(start, start + pageSize), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

/** Builds a page from a database count and the rows of that page. */
export function pageOf<T>(data: T[], total: number, page: number, pageSize: number): Page<T> {
  return { data, page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

/** Query strings arrive as text; empty values mean "not given". */
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const pageField = z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1));
const pageSizeField = z.preprocess(
  emptyToUndefined,
  z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
);
const searchField = z.preprocess(emptyToUndefined, z.string().trim().max(100).optional());
/** Search and page fields shared by every list query. */
export const listQueryFields = { search: searchField, page: pageField, pageSize: pageSizeField };
const isoDate = (message: string) => z.string().refine(isValidISODate, { message });
const optionalDate = (message: string) => z.preprocess(emptyToUndefined, isoDate(message).optional());

// ---------------------------------------------------------------------------------------------------------
// Customers

const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().trim().max(max).nullable().optional());

const customerFields = {
  name: z.string().trim().min(1, 'Enter the customer name').max(120),
  email: z.preprocess(
    emptyToUndefined,
    z.string().trim().toLowerCase().max(254).email('Enter a valid email address').nullable().optional(),
  ),
  phone: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{6,20}$/, 'Enter a phone number')
      .nullable()
      .optional(),
  ),
  gstin: z.preprocess(emptyToUndefined, gstinSchema.nullable().optional()),
  stateCode: stateCodeSchema,
  address: optionalText(300),
};

const gstinStateMessage = { message: 'The GSTIN must start with the state code', path: ['gstin'] };

/** POST /customers. */
export const createCustomerSchema = z.object(customerFields).strict().refine(gstinMatchesState, gstinStateMessage);
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

/** PATCH /customers/:id: any of the fields; `null` clears an optional one. */
export const updateCustomerSchema = z
  .object(customerFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .refine(gstinMatchesState, gstinStateMessage);
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

/** GET /customers?search=&page=&pageSize= */
export const listCustomersQuerySchema = z.object({ search: searchField, page: pageField, pageSize: pageSizeField });
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;

export interface CustomerRecord {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  gstin: string | null;
  stateCode: string;
  address: string | null;
}

/** A customer in a list, with how many invoices they have. */
export interface CustomerListItem extends CustomerRecord {
  invoiceCount: number;
}

// ---------------------------------------------------------------------------------------------------------
// Invoices

export const MAX_INVOICE_ITEMS = 100;
/** ₹10 crore per unit is far above anything a small business bills, and keeps every total a safe integer. */
export const MAX_UNIT_PRICE: Paise = 10_000_000_00;
export const MAX_QUANTITY = 1_000_000;

/** True when `n` has at most `places` decimals (0.1 + 0.2 style float noise is tolerated). */
function hasAtMostDecimals(n: number, places: number): boolean {
  const scaled = n * 10 ** places;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

export const invoiceItemInputSchema = z
  .object({
    description: z.string().trim().min(1, 'Describe the item').max(200),
    quantity: z
      .number({ message: 'Enter a quantity' })
      .positive('Quantity must be more than zero')
      .max(MAX_QUANTITY)
      .refine((n) => hasAtMostDecimals(n, 3), { message: 'Use at most three decimals' }),
    unitPrice: z
      .number({ message: 'Enter a price' })
      .int('Prices are whole paise')
      .min(0, 'Price cannot be negative')
      .max(MAX_UNIT_PRICE),
    gstRate: z
      .number({ message: 'Choose a GST rate' })
      .refine((r) => (GST_RATES as readonly number[]).includes(r), { message: 'Choose 0, 5, 12, 18 or 28%' }),
    discount: z.number().int('Discounts are whole paise').min(0, 'Discount cannot be negative').default(0),
  })
  .strict()
  .refine((item) => item.discount <= Math.round(item.quantity * item.unitPrice), {
    message: 'Discount cannot be more than the item amount',
    path: ['discount'],
  });
export type InvoiceItemInput = z.infer<typeof invoiceItemInputSchema>;

const itemsField = z
  .array(invoiceItemInputSchema)
  .min(1, 'Add at least one item')
  .max(MAX_INVOICE_ITEMS, `Use at most ${MAX_INVOICE_ITEMS} items`);

const invoiceFields = {
  customerId: z.string().trim().min(1, 'Choose a customer').max(64),
  issueDate: isoDate('Enter the invoice date'),
  dueDate: isoDate('Enter the due date'),
  notes: optionalText(1000),
  items: itemsField,
};

const dueAfterIssue = (v: { issueDate?: string; dueDate?: string }) =>
  !v.issueDate || !v.dueDate || !isValidISODate(v.issueDate) || !isValidISODate(v.dueDate) || v.dueDate >= v.issueDate;
const dueAfterIssueMessage = { message: 'The due date cannot be before the invoice date', path: ['dueDate'] };

/** POST /invoices: a new draft. The number, place of supply and totals are worked out by the API. */
export const createInvoiceSchema = z.object(invoiceFields).strict().refine(dueAfterIssue, dueAfterIssueMessage);
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

/** PATCH /invoices/:id (drafts only): any of the fields; `items` replaces every item. */
export const updateInvoiceSchema = z
  .object(invoiceFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .refine(dueAfterIssue, dueAfterIssueMessage);
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

export const INVOICE_SORTS = ['issueDate', 'dueDate', 'number', 'total'] as const;
export type InvoiceSort = (typeof INVOICE_SORTS)[number];

/** GET /invoices: search, filters, sorting and pagination. Unknown query fields are ignored. */
export const listInvoicesQuerySchema = z
  .object({
    status: z.preprocess(emptyToUndefined, z.enum(INVOICE_STATUSES as [InvoiceStatus, ...InvoiceStatus[]]).optional()),
    search: searchField,
    customerId: z.preprocess(emptyToUndefined, z.string().max(64).optional()),
    from: optionalDate('from must be a date written as YYYY-MM-DD'),
    to: optionalDate('to must be a date written as YYYY-MM-DD'),
    today: optionalDate('today must be a date written as YYYY-MM-DD'),
    sort: z.preprocess(emptyToUndefined, z.enum(INVOICE_SORTS).default('issueDate')),
    order: z.preprocess(emptyToUndefined, z.enum(['asc', 'desc']).default('desc')),
    page: pageField,
    pageSize: pageSizeField,
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must not be after to', path: ['from'] });
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;

/** Search, filter, sort and paginate invoice views: the same rules for the API and the demo data. */
export function queryInvoiceViews(views: readonly InvoiceView[], query: ListInvoicesQuery): Page<InvoiceView> {
  const search = query.search?.toLowerCase();
  const matching = views.filter(
    (v) =>
      (!query.status || v.status === query.status) &&
      (!query.customerId || v.customerId === query.customerId) &&
      (!query.from || v.issueDate >= query.from) &&
      (!query.to || v.issueDate <= query.to) &&
      (!search || v.number.toLowerCase().includes(search) || v.customerName.toLowerCase().includes(search)),
  );
  const direction = query.order === 'asc' ? 1 : -1;
  // Invoice numbers sort in natural order ("INV-10" after "INV-9"); that is also the tie-break, so pages never overlap.
  const byNumber = (a: InvoiceView, b: InvoiceView) => a.number.localeCompare(b.number, 'en', { numeric: true });
  const compare = (a: InvoiceView, b: InvoiceView): number => {
    if (query.sort === 'number') return byNumber(a, b);
    const ka = query.sort === 'total' ? a.totals.total : a[query.sort];
    const kb = query.sort === 'total' ? b.totals.total : b[query.sort];
    return ka === kb ? byNumber(a, b) : ka < kb ? -1 : 1;
  };
  const sorted = [...matching].sort((a, b) => compare(a, b) * direction);
  return paginate(sorted, query.page, query.pageSize);
}

/** Invoice numbers per business: a prefix plus a running number, e.g. "INV-0001". */
export function formatInvoiceNumber(prefix: string, sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new RangeError(`Not a valid invoice sequence: ${sequence}`);
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}

/** What may be done with an invoice in a given state. */
export const INVOICE_ACTIONS = {
  /** Only drafts can be edited or deleted; a sent invoice is a legal document. */
  edit: ['draft'],
  delete: ['draft'],
  send: ['draft'],
  cancel: ['draft', 'sent'],
} as const satisfies Record<string, readonly string[]>;

export function canDo(action: keyof typeof INVOICE_ACTIONS, state: string): boolean {
  return (INVOICE_ACTIONS[action] as readonly string[]).includes(state);
}

/** One item on an invoice page: what was stored plus its own tax. */
export interface InvoiceItemView extends Required<InvoiceItem> {
  position: number;
  totals: TaxBreakdown;
}

/** GET /invoices/:id: an invoice with its customer, items, payments and every derived figure. */
export interface InvoiceDetail extends InvoiceView {
  customer: CustomerRecord;
  supplyType: SupplyType;
  notes: string | null;
  items: InvoiceItemView[];
  payments: Payment[];
  amountPaid: Paise;
  /** Taken off the total by credit notes, GST included. */
  credited: Paise;
}

/** The items of an invoice with each one's tax, numbered from 1. */
export function itemViews(items: readonly InvoiceItem[], supplyType: SupplyType): InvoiceItemView[] {
  return items.map((item, i) => ({
    position: i + 1,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    gstRate: item.gstRate,
    discount: item.discount ?? 0,
    totals: lineTax(item, supplyType),
  }));
}

/** Totals for items typed into a form, without throwing on half-filled rows (they are skipped). */
export function previewTotals(items: readonly Partial<InvoiceItem>[], supplyType: SupplyType): TaxBreakdown {
  const complete = items.filter((item): item is InvoiceItem => {
    try {
      lineTax(item as InvoiceItem, supplyType);
      return true;
    } catch {
      return false;
    }
  });
  return invoiceTotals(complete, supplyType);
}
