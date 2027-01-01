/** An amount of money in paise (1 rupee = 100 paise). Always a whole number, so totals never drift. */
export type Paise = number;

/** A calendar date as YYYY-MM-DD, with no time or time zone. */
export type ISODate = string;

/** GST slabs in use in India, as a percentage. */
export const GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof GST_RATES)[number];

/**
 * Intra-state supplies split GST equally into CGST and SGST.
 * Inter-state supplies charge the whole amount as IGST.
 */
export type SupplyType = 'intra_state' | 'inter_state';

/** One line item on an invoice. */
export interface InvoiceItem {
  description: string;
  quantity: number;
  /** Price of one unit before GST. */
  unitPrice: Paise;
  gstRate: GstRate;
  /** Amount taken off this item before GST (a trade discount lowers the taxable value). Defaults to 0. */
  discount?: Paise;
}

export interface Payment {
  date: ISODate;
  amount: Paise;
}

/** One line of a credit note: a taxable amount taken back at one of the invoice's GST rates. */
export interface CreditNoteItem {
  description: string;
  /** Taxable value credited, before GST. */
  amount: Paise;
  gstRate: GstRate;
}

/** A credit note issued against an invoice, in the shape the balance and report rules need. */
export interface InvoiceCredit {
  id?: string;
  number?: string;
  date: ISODate;
  items: CreditNoteItem[];
}

/**
 * Where the invoice is in its life: a draft can still be edited, a sent invoice is final and is owed,
 * a cancelled invoice is kept for the record but owes nothing. Payment status is derived, never stored.
 */
export const INVOICE_STATES = ['draft', 'sent', 'cancelled'] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];

export interface Invoice {
  id: string;
  number: string;
  customerId?: string;
  customerName: string;
  issueDate: ISODate;
  dueDate: ISODate;
  supplyType: SupplyType;
  state: InvoiceState;
  items: InvoiceItem[];
  payments: Payment[];
  /** Credit notes issued against the invoice; missing means none. */
  credits?: InvoiceCredit[];
}

export type InvoiceStatus = 'draft' | 'cancelled' | 'paid' | 'partially_paid' | 'due' | 'overdue';

export interface TaxBreakdown {
  /** Quantity × unit price, before any discount. */
  subtotal: Paise;
  discount: Paise;
  /** subtotal − discount: the value GST is charged on. */
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  total: Paise;
}
