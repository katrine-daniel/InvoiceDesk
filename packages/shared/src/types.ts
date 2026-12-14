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

export interface InvoiceLine {
  description: string;
  quantity: number;
  /** Price of one unit before GST. */
  unitPrice: Paise;
  gstRate: GstRate;
}

export interface Payment {
  date: ISODate;
  amount: Paise;
}

/** What the business has done with the invoice. Payment status is derived, never stored. */
export type InvoiceState = 'draft' | 'issued' | 'cancelled';

export interface Invoice {
  id: string;
  number: string;
  customerName: string;
  issueDate: ISODate;
  dueDate: ISODate;
  supplyType: SupplyType;
  state: InvoiceState;
  lines: InvoiceLine[];
  payments: Payment[];
}

export type InvoiceStatus = 'draft' | 'cancelled' | 'paid' | 'partially_paid' | 'due' | 'overdue';

export interface TaxBreakdown {
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  total: Paise;
}
