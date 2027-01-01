import { describe, expect, it } from 'vitest';
import { buildGstReport, gstReportQuerySchema, monthRange, reportRange, type BillRecord, type Invoice } from '../src';

const invoice = (over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-1',
  customerName: 'Sharma Traders',
  issueDate: '2026-12-05',
  dueDate: '2026-12-20',
  supplyType: 'intra_state',
  state: 'sent',
  // ₹1,000 at 18% and ₹500 at 5%
  items: [
    { description: 'Board', quantity: 1, unitPrice: 100_000, gstRate: 18 },
    { description: 'Pamphlets', quantity: 1, unitPrice: 50_000, gstRate: 5 },
  ],
  payments: [],
  ...over,
});

const bill = (over: Partial<BillRecord>): BillRecord => ({
  id: 'b1',
  status: 'saved',
  vendorName: 'Paper Mart (demo)',
  vendorGstin: '27AAAAA0000A1Z5',
  billNumber: 'PM-9',
  billDate: '2026-12-10',
  taxable: 20_000,
  cgst: 1_800,
  sgst: 1_800,
  igst: 0,
  total: 23_600,
  notes: null,
  fileName: 'bill.pdf',
  fileSize: 1,
  pageCount: 1,
  uploadedAt: '2026-12-10T00:00:00Z',
  ...over,
});

const range = { from: '2026-12-01', to: '2026-12-31', today: '2026-12-22' };

describe('GST report', () => {
  it('adds up output tax on sent invoices, by rate', () => {
    const report = buildGstReport({
      ...range,
      invoices: [
        invoice({ number: 'INV-1' }),
        invoice({ number: 'INV-2', supplyType: 'inter_state', issueDate: '2026-12-31' }),
      ],
      bills: [],
    });
    expect(report.sales).toMatchObject({
      count: 2,
      taxable: 300_000,
      cgst: 10_250,
      sgst: 10_250,
      igst: 20_500,
      total: 341_000,
    });
    expect(report.sales.byRate).toEqual([
      { rate: 5, taxable: 100_000, cgst: 1_250, sgst: 1_250, igst: 2_500 },
      { rate: 18, taxable: 200_000, cgst: 9_000, sgst: 9_000, igst: 18_000 },
    ]);
    expect(report.sales.invoices.map((i) => i.number)).toEqual(['INV-1', 'INV-2']);
  });

  it('leaves out drafts, cancelled invoices and other months', () => {
    const report = buildGstReport({
      ...range,
      invoices: [
        invoice({ number: 'D', state: 'draft' }),
        invoice({ number: 'C', state: 'cancelled' }),
        invoice({ number: 'N', issueDate: '2026-11-30' }),
        invoice({ number: 'J', issueDate: '2027-01-01' }),
      ],
      bills: [],
    });
    expect(report.sales.count).toBe(0);
    expect(report.sales.total).toBe(0);
  });

  it('filters sales by payment status', () => {
    const paid = invoice({ number: 'P', payments: [{ date: '2026-12-06', amount: 170_500 }] });
    const overdue = invoice({ number: 'O', dueDate: '2026-12-10' });
    const report = buildGstReport({ ...range, invoices: [paid, overdue], bills: [], status: 'overdue' });
    expect(report.sales.invoices.map((i) => [i.number, i.status])).toEqual([['O', 'overdue']]);
  });

  it('counts input tax on saved bills only, and works out the net tax', () => {
    const report = buildGstReport({
      ...range,
      invoices: [invoice({})],
      bills: [
        bill({}),
        bill({ id: 'b2', status: 'needs_review' }),
        bill({ id: 'b3', billDate: '2026-11-30' }),
        bill({ id: 'b4', billDate: null }),
        bill({ id: 'b5', billNumber: 'PM-10', igst: 900, cgst: 0, sgst: 0, taxable: 5_000, total: 5_900 }),
      ],
    });
    expect(report.purchases).toMatchObject({ count: 2, taxable: 25_000, cgst: 1_800, sgst: 1_800, igst: 900 });
    // Output CGST and SGST are 10,250 each, with no IGST on sales.
    expect(report.netTax).toEqual({ cgst: 8_450, sgst: 8_450, igst: -900, total: 16_000 });
  });

  it('takes credit notes dated in the period off the output tax, whatever the invoice date', () => {
    const credited = (number: string, issueDate: string, noteDate: string, state: Invoice['state'] = 'sent') =>
      invoice({
        number,
        issueDate,
        state,
        credits: [
          {
            id: `cn-${number}`,
            number: `CN-${number}`,
            date: noteDate,
            items: [
              { description: 'Board returned', amount: 50_000, gstRate: 18 },
              { description: 'Reprint', amount: 10_000, gstRate: 5 },
            ],
          },
        ],
      });
    const report = buildGstReport({
      ...range,
      invoices: [
        credited('INV-1', '2026-11-20', '2026-12-02'),
        credited('INV-2', '2026-12-05', '2027-01-03'),
        credited('INV-3', '2026-12-06', '2026-12-09', 'cancelled'),
      ],
      bills: [],
    });
    // Only INV-1's note (issued in November, credited in December) counts: 4,500 + 250 per head.
    expect(report.credits).toMatchObject({ count: 1, taxable: 60_000, cgst: 4_750, sgst: 4_750, igst: 0 });
    expect(report.credits.notes[0]).toMatchObject({ number: 'CN-INV-1', invoiceNumber: 'INV-1', total: 69_500 });
    expect(report.credits.byRate).toEqual([
      { rate: 5, taxable: 10_000, cgst: 250, sgst: 250, igst: 0 },
      { rate: 18, taxable: 50_000, cgst: 4_500, sgst: 4_500, igst: 0 },
    ]);
    // INV-2 is December's sale: 10,250 per head, less the credit note.
    expect(report.sales.count).toBe(1);
    expect(report.netTax).toEqual({ cgst: 5_500, sgst: 5_500, igst: 0, total: 11_000 });
  });
});

describe('report periods', () => {
  it('knows month lengths, including leap years', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(() => monthRange('2026-13')).toThrow();
  });

  it('accepts a month or a range of up to a year', () => {
    expect(reportRange(gstReportQuerySchema.parse({ month: '2026-04' }))).toEqual({
      from: '2026-04-01',
      to: '2026-04-30',
    });
    expect(reportRange(gstReportQuerySchema.parse({ from: '2026-04-01', to: '2027-03-31' }))).toEqual({
      from: '2026-04-01',
      to: '2027-03-31',
    });
    for (const bad of [
      {},
      { month: '2026-4' },
      { month: '2026-04', from: '2026-04-01' },
      { from: '2026-04-01' },
      { from: '2026-05-01', to: '2026-04-01' },
      { from: '2026-01-01', to: '2027-01-02' },
      { month: '2026-04', status: 'draft' },
    ]) {
      expect(gstReportQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
