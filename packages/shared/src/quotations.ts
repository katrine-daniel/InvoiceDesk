import { z } from 'zod';
import { daysBetween, isValidISODate } from './dates';
import { invoiceTotals } from './gst';
import {
  invoiceItemInputSchema,
  MAX_INVOICE_ITEMS,
  paginate,
  type CustomerRecord,
  type InvoiceItemView,
  type Page,
} from './invoicing';
import type { InvoiceItem, ISODate, SupplyType, TaxBreakdown } from './types';

/**
 * Quotations (estimates): a priced offer to a customer with the same items and GST as an invoice, valid until
 * a date. A quotation is written as a draft, sent, then accepted or declined by the customer; a sent or accepted
 * quotation is converted into a draft invoice with the same items, once.
 */

export const QUOTATION_STATES = ['draft', 'sent', 'accepted', 'declined', 'converted'] as const;
export type QuotationState = (typeof QUOTATION_STATES)[number];

/** What screens show: the stored state, or `expired` for a sent quotation past its validity. */
export type QuotationStatus = QuotationState | 'expired';
export const QUOTATION_STATUSES: readonly QuotationStatus[] = [
  'draft',
  'sent',
  'expired',
  'accepted',
  'declined',
  'converted',
];

export const QUOTATION_STATUS_LABELS: Record<QuotationStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  expired: 'Expired',
  accepted: 'Accepted',
  declined: 'Declined',
  converted: 'Converted',
};

export const QUOTATION_PREFIX = 'QUO';

/** QUO-0001, QUO-0002, … numbered per business, separately from invoices. */
export function formatQuotationNumber(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new RangeError(`Not a valid quotation sequence: ${sequence}`);
  return `${QUOTATION_PREFIX}-${String(sequence).padStart(4, '0')}`;
}

/** A quotation in the shape the rules need. */
export interface Quotation {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: ISODate;
  validUntil: ISODate;
  supplyType: SupplyType;
  state: QuotationState;
  items: InvoiceItem[];
  /** The invoice it was converted into, once converted. */
  invoiceId: string | null;
}

export function quotationStatus(quotation: Pick<Quotation, 'state' | 'validUntil'>, today: ISODate): QuotationStatus {
  if (quotation.state === 'sent' && daysBetween(quotation.validUntil, today) > 0) return 'expired';
  return quotation.state;
}

/** What may be done with a quotation in a given state. */
export const QUOTATION_ACTIONS = {
  edit: ['draft'],
  delete: ['draft'],
  send: ['draft'],
  accept: ['sent'],
  decline: ['sent'],
  convert: ['sent', 'accepted'],
} as const satisfies Record<string, readonly QuotationState[]>;
export type QuotationAction = keyof typeof QUOTATION_ACTIONS;

/**
 * Why an action is not allowed now, or null when it is. A sent quotation past its validity can be declined
 * but no longer accepted or converted.
 */
export function quotationActionProblem(
  quotation: Pick<Quotation, 'state' | 'validUntil'>,
  action: QuotationAction,
  today: ISODate,
): string | null {
  if (!(QUOTATION_ACTIONS[action] as readonly string[]).includes(quotation.state)) {
    if (quotation.state === 'converted') return 'This quotation was already converted into an invoice';
    return `A quotation that is ${quotation.state} cannot be ${ACTION_PAST[action]}`;
  }
  if ((action === 'accept' || action === 'convert') && quotationStatus(quotation, today) === 'expired')
    return `This quotation expired on ${quotation.validUntil}`;
  return null;
}

const ACTION_PAST: Record<QuotationAction, string> = {
  edit: 'edited',
  delete: 'deleted',
  send: 'sent',
  accept: 'accepted',
  decline: 'declined',
  convert: 'converted',
};

/** The invoice made from a quotation is due this many days after its date. */
export const CONVERTED_INVOICE_DUE_DAYS = 15;

// ---------------------------------------------------------------------------------------------------------
// Requests

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const isoDate = (message: string) => z.string().refine(isValidISODate, { message });

const quotationFields = {
  customerId: z.string().trim().min(1, 'Choose a customer').max(64),
  issueDate: isoDate('Enter the quotation date'),
  validUntil: isoDate('Enter the date the quotation is valid until'),
  notes: z.preprocess(emptyToUndefined, z.string().trim().max(1000).nullable().optional()),
  items: z
    .array(invoiceItemInputSchema)
    .min(1, 'Add at least one item')
    .max(MAX_INVOICE_ITEMS, `Use at most ${MAX_INVOICE_ITEMS} items`),
};

const validAfterIssue = (v: { issueDate?: string; validUntil?: string }) =>
  !v.issueDate ||
  !v.validUntil ||
  !isValidISODate(v.issueDate) ||
  !isValidISODate(v.validUntil) ||
  v.validUntil >= v.issueDate;
const validAfterIssueMessage = {
  message: 'The quotation cannot expire before its date',
  path: ['validUntil'],
};

/** POST /quotations: a new draft. The number, place of supply and totals are worked out by the API. */
export const createQuotationSchema = z.object(quotationFields).strict().refine(validAfterIssue, validAfterIssueMessage);
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;

/** PATCH /quotations/:id (drafts only): any of the fields; `items` replaces every item. */
export const updateQuotationSchema = z
  .object(quotationFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .refine(validAfterIssue, validAfterIssueMessage);
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;

/** GET /quotations: status, search by number or customer, and pages. */
export const listQuotationsQuerySchema = z.object({
  status: z.preprocess(
    emptyToUndefined,
    z.enum(QUOTATION_STATUSES as [QuotationStatus, ...QuotationStatus[]]).optional(),
  ),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(20)),
});
export type ListQuotationsQuery = z.infer<typeof listQuotationsQuerySchema>;

// ---------------------------------------------------------------------------------------------------------
// Views

/** A quotation in a list. */
export interface QuotationView {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: ISODate;
  validUntil: ISODate;
  state: QuotationState;
  status: QuotationStatus;
  totals: TaxBreakdown;
  invoiceId: string | null;
}

/** GET /quotations/:id. */
export interface QuotationDetail extends QuotationView {
  customer: CustomerRecord;
  supplyType: SupplyType;
  notes: string | null;
  items: InvoiceItemView[];
  /** The invoice's number once converted. */
  invoiceNumber: string | null;
}

export function quotationView(quotation: Quotation, today: ISODate): QuotationView {
  return {
    id: quotation.id,
    number: quotation.number,
    customerId: quotation.customerId,
    customerName: quotation.customerName,
    issueDate: quotation.issueDate,
    validUntil: quotation.validUntil,
    state: quotation.state,
    status: quotationStatus(quotation, today),
    totals: invoiceTotals(quotation.items, quotation.supplyType),
    invoiceId: quotation.invoiceId,
  };
}

/** Filter by status and search, newest first (then by number), and cut one page. */
export function queryQuotationViews(views: readonly QuotationView[], query: ListQuotationsQuery): Page<QuotationView> {
  const search = query.search?.toLowerCase();
  const matching = views.filter(
    (v) =>
      (!query.status || v.status === query.status) &&
      (!search || v.number.toLowerCase().includes(search) || v.customerName.toLowerCase().includes(search)),
  );
  const sorted = [...matching].sort(
    (a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number, 'en', { numeric: true }),
  );
  return paginate(sorted, query.page, query.pageSize);
}
