import { z } from 'zod';
import { isValidISODate } from './dates';
import { creditLineTax, creditNoteTotals } from './credit-notes';
import { invoiceTotals, lineTax } from './gst';
import { invoiceStatus } from './status';
import type { BillRecord } from './bills';
import type { GstRate, Invoice, InvoiceStatus, ISODate, Paise } from './types';

/**
 * Monthly GST report: output tax on sales (sent invoices), less the credit notes dated in the period, input
 * tax on purchases (saved bills) and the difference. Drafts and cancelled invoices carry no GST, and bills
 * still waiting for review are left out.
 */

/** Payment statuses a sales filter can pick; drafts and cancelled invoices are never in the report. */
export const GST_SALES_STATUSES = ['paid', 'partially_paid', 'due', 'overdue'] as const;
export type GstSalesStatus = (typeof GST_SALES_STATUSES)[number];

export interface TaxTotals {
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  total: Paise;
}

export interface GstSalesRow extends TaxTotals {
  id: string;
  number: string;
  date: ISODate;
  customerName: string;
  supplyType: Invoice['supplyType'];
  status: InvoiceStatus;
}

export interface GstCreditRow extends TaxTotals {
  id: string;
  number: string;
  date: ISODate;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  supplyType: Invoice['supplyType'];
}

export interface GstPurchaseRow extends TaxTotals {
  id: string;
  billNumber: string | null;
  date: ISODate;
  vendorName: string | null;
  vendorGstin: string | null;
}

export interface GstRateRow extends Omit<TaxTotals, 'total'> {
  rate: GstRate;
}

export interface GstReport {
  from: ISODate;
  to: ISODate;
  sales: TaxTotals & { count: number; byRate: GstRateRow[]; invoices: GstSalesRow[] };
  /** Credit notes dated in the period (of any invoice date): they take output tax back. */
  credits: TaxTotals & { count: number; byRate: GstRateRow[]; notes: GstCreditRow[] };
  purchases: TaxTotals & { count: number; bills: GstPurchaseRow[] };
  /**
   * Output tax less credit notes, minus input tax credit, per head. Negative means more credit than tax this
   * period.
   */
  netTax: Omit<TaxTotals, 'taxable'>;
}

const ZERO: TaxTotals = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };

function add(a: TaxTotals, b: TaxTotals): TaxTotals {
  return {
    taxable: a.taxable + b.taxable,
    cgst: a.cgst + b.cgst,
    sgst: a.sgst + b.sgst,
    igst: a.igst + b.igst,
    total: a.total + b.total,
  };
}

/** First and last day of a YYYY-MM month. */
export function monthRange(month: string): { from: ISODate; to: ISODate } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  const year = Number(match?.[1]);
  const m = Number(match?.[2]);
  if (!match || m < 1 || m > 12) throw new RangeError('Month must be written as YYYY-MM.');
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${match[1]}-${match[2]}-01`, to: `${match[1]}-${match[2]}-${String(last).padStart(2, '0')}` };
}

const MAX_REPORT_DAYS = 366;

/** GET /reports/gst: a `month`, or a `from`/`to` range of up to a year, and an optional sales status. */
export const gstReportQuerySchema = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Write the month as YYYY-MM')
      .optional(),
    from: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
    to: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
    status: z.enum(GST_SALES_STATUSES).optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.month && (q.from || q.to))
      ctx.addIssue({ code: 'custom', message: 'Send a month or a date range, not both', path: ['month'] });
    if (!q.month && (!q.from || !q.to))
      ctx.addIssue({ code: 'custom', message: 'Send a month, or both from and to', path: ['month'] });
    if (q.from && q.to) {
      const days = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
      if (days < 0) ctx.addIssue({ code: 'custom', message: 'from must not be after to', path: ['from'] });
      else if (days >= MAX_REPORT_DAYS)
        ctx.addIssue({ code: 'custom', message: 'A report covers at most one year', path: ['to'] });
    }
  });
export type GstReportQuery = z.infer<typeof gstReportQuerySchema>;

/** The date range a valid query asks for. */
export function reportRange(query: GstReportQuery): { from: ISODate; to: ISODate } {
  return query.month ? monthRange(query.month) : { from: query.from!, to: query.to! };
}

export interface GstReportInput {
  from: ISODate;
  to: ISODate;
  /** The date payment status is worked out against (for the status filter). */
  today: ISODate;
  invoices: readonly Invoice[];
  bills: readonly BillRecord[];
  status?: GstSalesStatus;
}

export function buildGstReport({ from, to, today, invoices, bills, status }: GstReportInput): GstReport {
  const inRange = (d: ISODate | null): d is ISODate => d !== null && d >= from && d <= to;

  const salesRows: GstSalesRow[] = [];
  const byRate = new Map<GstRate, GstRateRow>();
  for (const invoice of invoices) {
    if (invoice.state !== 'sent' || !inRange(invoice.issueDate)) continue;
    const rowStatus = invoiceStatus(invoice, today);
    if (status && rowStatus !== status) continue;
    const t = invoiceTotals(invoice.items, invoice.supplyType);
    salesRows.push({
      id: invoice.id,
      number: invoice.number,
      date: invoice.issueDate,
      customerName: invoice.customerName,
      supplyType: invoice.supplyType,
      status: rowStatus,
      taxable: t.taxable,
      cgst: t.cgst,
      sgst: t.sgst,
      igst: t.igst,
      total: t.total,
    });
    for (const item of invoice.items) {
      const line = lineTax(item, invoice.supplyType);
      const row = byRate.get(item.gstRate) ?? { rate: item.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
      row.taxable += line.taxable;
      row.cgst += line.cgst;
      row.sgst += line.sgst;
      row.igst += line.igst;
      byRate.set(item.gstRate, row);
    }
  }
  salesRows.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));

  // A credit note counts in the period it is dated in, whenever its invoice was issued.
  const creditRows: GstCreditRow[] = [];
  const creditByRate = new Map<GstRate, GstRateRow>();
  for (const invoice of invoices) {
    if (invoice.state !== 'sent' || !invoice.credits?.length) continue;
    if (status && invoiceStatus(invoice, today) !== status) continue;
    for (const note of invoice.credits) {
      if (!inRange(note.date)) continue;
      const t = creditNoteTotals(note.items, invoice.supplyType);
      creditRows.push({
        id: note.id ?? '',
        number: note.number ?? '',
        date: note.date,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        customerName: invoice.customerName,
        supplyType: invoice.supplyType,
        taxable: t.taxable,
        cgst: t.cgst,
        sgst: t.sgst,
        igst: t.igst,
        total: t.total,
      });
      for (const item of note.items) {
        const line = creditLineTax(item, invoice.supplyType);
        const row = creditByRate.get(item.gstRate) ?? { rate: item.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        row.taxable += line.taxable;
        row.cgst += line.cgst;
        row.sgst += line.sgst;
        row.igst += line.igst;
        creditByRate.set(item.gstRate, row);
      }
    }
  }
  creditRows.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));

  const purchaseRows: GstPurchaseRow[] = bills
    .filter((b) => b.status === 'saved' && inRange(b.billDate))
    .map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      date: b.billDate!,
      vendorName: b.vendorName,
      vendorGstin: b.vendorGstin,
      taxable: b.taxable ?? 0,
      cgst: b.cgst ?? 0,
      sgst: b.sgst ?? 0,
      igst: b.igst ?? 0,
      total: b.total ?? 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.billNumber ?? '').localeCompare(b.billNumber ?? ''));

  const sales = salesRows.reduce<TaxTotals>(add, ZERO);
  const credits = creditRows.reduce<TaxTotals>(add, ZERO);
  const purchases = purchaseRows.reduce<TaxTotals>(add, ZERO);
  const cgst = sales.cgst - credits.cgst - purchases.cgst;
  const sgst = sales.sgst - credits.sgst - purchases.sgst;
  const igst = sales.igst - credits.igst - purchases.igst;
  return {
    from,
    to,
    sales: {
      ...pick(sales),
      count: salesRows.length,
      byRate: [...byRate.values()].sort((a, b) => a.rate - b.rate),
      invoices: salesRows,
    },
    credits: {
      ...pick(credits),
      count: creditRows.length,
      byRate: [...creditByRate.values()].sort((a, b) => a.rate - b.rate),
      notes: creditRows,
    },
    purchases: { ...pick(purchases), count: purchaseRows.length, bills: purchaseRows },
    netTax: { cgst, sgst, igst, total: cgst + sgst + igst },
  };
}

function pick(t: TaxTotals): TaxTotals {
  return { taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total };
}
