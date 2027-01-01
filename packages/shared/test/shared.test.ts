import { describe, expect, it } from 'vitest';
import {
  addDays,
  balanceDue,
  daysBetween,
  daysOverdue,
  formatINR,
  invoiceStatus,
  invoiceTotals,
  invoiceView,
  isInvoiceStatus,
  isValidISODate,
  lineTax,
  rupeesToPaise,
  summarize,
  todayIn,
  type Invoice,
} from '../src';

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv_1',
    number: 'INV-001',
    customerName: 'Sharma Traders',
    issueDate: '2026-12-01',
    dueDate: '2026-12-15',
    supplyType: 'intra_state',
    state: 'sent',
    // ₹1,000 at 18% GST = ₹1,180
    items: [{ description: 'Signage', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
    payments: [],
    ...overrides,
  };
}

describe('dates', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('1/12/2026')).toBe(false);
  });

  it('counts whole days across months and years', () => {
    expect(daysBetween('2026-12-25', '2027-01-04')).toBe(10);
    expect(daysBetween('2026-12-04', '2026-12-01')).toBe(-3);
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it("reads today's date in India, not in UTC", () => {
    // 20:00 UTC on 10 Dec is already 01:30 on 11 Dec in India.
    expect(todayIn('Asia/Kolkata', new Date('2026-12-10T20:00:00Z'))).toBe('2026-12-11');
  });
});

describe('money', () => {
  it('formats with lakh grouping', () => {
    expect(formatINR(12_345_678)).toBe('₹1,23,456.78');
    expect(formatINR(0)).toBe('₹0.00');
  });

  it('parses what people type', () => {
    expect(rupeesToPaise('1,250.5')).toBe(125_050);
    expect(rupeesToPaise('₹ 99')).toBe(9_900);
    expect(rupeesToPaise(0.07)).toBe(7);
    expect(() => rupeesToPaise('12.345')).toThrow();
    expect(() => rupeesToPaise('-5')).toThrow();
  });
});

describe('GST', () => {
  it('splits intra-state tax into CGST and SGST', () => {
    expect(lineTax({ description: 'x', quantity: 2, unitPrice: 50_000, gstRate: 18 }, 'intra_state')).toEqual({
      subtotal: 100_000,
      discount: 0,
      taxable: 100_000,
      cgst: 9_000,
      sgst: 9_000,
      igst: 0,
      total: 118_000,
    });
  });

  it('charges inter-state tax as IGST', () => {
    const t = lineTax({ description: 'x', quantity: 1, unitPrice: 100_000, gstRate: 12 }, 'inter_state');
    expect(t).toMatchObject({ igst: 12_000, cgst: 0, sgst: 0, total: 112_000 });
  });

  it('never loses the odd paisa when splitting', () => {
    // ₹0.15 at 5% = 0.75 paise -> rounds to 1 paisa of tax.
    const t = lineTax({ description: 'x', quantity: 1, unitPrice: 15, gstRate: 5 }, 'intra_state');
    expect(t.cgst + t.sgst).toBe(1);
  });

  it('adds up every line', () => {
    const totals = invoiceTotals(
      [
        { description: 'Printing', quantity: 3, unitPrice: 20_000, gstRate: 18 },
        { description: 'Design', quantity: 1, unitPrice: 50_000, gstRate: 0 },
      ],
      'intra_state',
    );
    expect(totals).toEqual({
      subtotal: 110_000,
      discount: 0,
      taxable: 110_000,
      cgst: 5_400,
      sgst: 5_400,
      igst: 0,
      total: 120_800,
    });
  });

  it('rejects lines that cannot be right', () => {
    expect(() => lineTax({ description: 'x', quantity: 0, unitPrice: 100, gstRate: 18 }, 'intra_state')).toThrow();
    expect(() => lineTax({ description: 'x', quantity: 1, unitPrice: 10.5, gstRate: 18 }, 'intra_state')).toThrow();
    // @ts-expect-error 15% is not a GST slab
    expect(() => lineTax({ description: 'x', quantity: 1, unitPrice: 100, gstRate: 15 }, 'intra_state')).toThrow();
  });
});

describe('status', () => {
  it('is due before the due date and overdue after it', () => {
    expect(invoiceStatus(invoice(), '2026-12-15')).toBe('due');
    expect(invoiceStatus(invoice(), '2026-12-16')).toBe('overdue');
    expect(daysOverdue(invoice(), '2026-12-20')).toBe(5);
  });

  it('tracks part payments and full settlement', () => {
    const part = invoice({ payments: [{ date: '2026-12-05', amount: 50_000 }] });
    expect(invoiceStatus(part, '2026-12-10')).toBe('partially_paid');
    expect(balanceDue(part)).toBe(68_000);

    const paid = invoice({
      payments: [
        { date: '2026-12-05', amount: 50_000 },
        { date: '2026-12-20', amount: 68_000 },
      ],
    });
    expect(invoiceStatus(paid, '2026-12-30')).toBe('paid');
    expect(daysOverdue(paid, '2026-12-30')).toBe(0);
  });

  it('keeps drafts and cancelled invoices out of payment status', () => {
    expect(invoiceStatus(invoice({ state: 'draft' }), '2027-01-30')).toBe('draft');
    expect(invoiceStatus(invoice({ state: 'cancelled' }), '2027-01-30')).toBe('cancelled');
  });

  it('does not report a negative balance when a customer overpays', () => {
    expect(balanceDue(invoice({ payments: [{ date: '2026-12-02', amount: 200_000 }] }))).toBe(0);
  });
});

describe('summary', () => {
  it('totals outstanding, overdue and collected money', () => {
    const s = summarize(
      [
        invoice({ id: 'a', dueDate: '2026-12-01' }), // overdue 118,000
        invoice({ id: 'b', payments: [{ date: '2026-12-05', amount: 18_000 }] }), // part paid, 100,000 left
        invoice({ id: 'c', payments: [{ date: '2026-12-05', amount: 118_000 }] }), // paid
        invoice({ id: 'd', state: 'draft' }),
      ],
      '2026-12-10',
    );
    expect(s).toEqual({
      outstanding: 218_000,
      overdue: 118_000,
      collected: 136_000,
      counts: { draft: 1, cancelled: 0, paid: 1, partially_paid: 1, due: 0, overdue: 1 },
    });
  });
});

describe('invoiceView', () => {
  it('shows a draft with its totals but nothing owed', () => {
    const v = invoiceView(invoice({ state: 'draft' }), '2026-12-20');
    expect(v).toMatchObject({ status: 'draft', balanceDue: 0, daysOverdue: 0, totals: { total: 118_000 } });
  });

  it('shows an overdue invoice with its balance and days late', () => {
    expect(invoiceView(invoice(), '2026-12-20')).toMatchObject({
      status: 'overdue',
      balanceDue: 118_000,
      daysOverdue: 5,
    });
  });

  it('recognises status names', () => {
    expect(isInvoiceStatus('partially_paid')).toBe(true);
    expect(isInvoiceStatus('late')).toBe(false);
  });
});
