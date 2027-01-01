import { describe, expect, it } from 'vitest';
import {
  amountCredited,
  balanceDue,
  checkCreditNote,
  createCreditNoteSchema,
  creditNoteItems,
  creditNoteRecord,
  creditNoteTotals,
  formatCreditNoteNumber,
  invoiceStatus,
  summarize,
  type Invoice,
} from '../src';

// ₹1,000 at 18% and ₹500 at 5%, intra-state: 1,000 + 180 + 500 + 25 = ₹1,705.
const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: 'i1',
  number: 'INV-0001',
  customerName: 'Acme',
  issueDate: '2026-12-01',
  dueDate: '2026-12-31',
  supplyType: 'intra_state',
  state: 'sent',
  items: [
    { description: 'Chairs', quantity: 2, unitPrice: 50_000, gstRate: 18 },
    { description: 'Books', quantity: 1, unitPrice: 50_000, gstRate: 5 },
  ],
  payments: [],
  ...over,
});

describe('credit note numbers and totals', () => {
  it('numbers credit notes CN-0001 onwards', () => {
    expect(formatCreditNoteNumber(1)).toBe('CN-0001');
    expect(formatCreditNoteNumber(12345)).toBe('CN-12345');
    expect(() => formatCreditNoteNumber(0)).toThrow(RangeError);
  });

  it('works out GST on each line like an invoice item', () => {
    const items = [
      { description: 'Return', amount: 10_000, gstRate: 18 as const },
      { description: 'Fix', amount: 10_001, gstRate: 5 as const },
    ];
    expect(creditNoteTotals(items, 'intra_state')).toEqual({
      subtotal: 20_001,
      discount: 0,
      taxable: 20_001,
      cgst: 900 + 250,
      sgst: 900 + 250,
      igst: 0,
      total: 20_001 + 1_800 + 500,
    });
    expect(creditNoteTotals(items, 'inter_state').igst).toBe(2_300);
  });

  it('lowers the balance due and settles an invoice credited in full', () => {
    const credited = invoice({
      credits: [{ date: '2026-12-05', items: [{ description: 'Return', amount: 50_000, gstRate: 18 }] }],
    });
    expect(amountCredited(credited)).toBe(59_000);
    expect(balanceDue(credited)).toBe(170_500 - 59_000);
    const settled = invoice({
      payments: [{ date: '2026-12-10', amount: 111_500 }],
      credits: credited.credits,
    });
    expect(balanceDue(settled)).toBe(0);
    expect(invoiceStatus(settled, '2026-12-20')).toBe('paid');
    expect(summarize([settled, credited], '2026-12-20').outstanding).toBe(111_500);
  });
});

describe('creating credit notes', () => {
  it('accepts a valid request and types its lines', () => {
    const input = createCreditNoteSchema.parse({
      date: '2026-12-05',
      reason: '  Two chairs returned ',
      items: [{ description: 'Chairs', amount: 10_000, gstRate: 18 }],
    });
    expect(input.reason).toBe('Two chairs returned');
    expect(creditNoteItems(input)).toEqual([{ description: 'Chairs', amount: 10_000, gstRate: 18 }]);
  });

  it('refuses missing reasons, empty lines, odd rates and fractions of a paisa', () => {
    const bad = (body: unknown) => createCreditNoteSchema.safeParse(body).success;
    const line = { description: 'x', amount: 100, gstRate: 18 };
    expect(bad({ date: '2026-12-05', reason: '', items: [line] })).toBe(false);
    expect(bad({ date: '2026-12-05', reason: 'r', items: [] })).toBe(false);
    expect(bad({ date: '2026-12-05', reason: 'r', items: [{ ...line, gstRate: 10 }] })).toBe(false);
    expect(bad({ date: '2026-12-05', reason: 'r', items: [{ ...line, amount: 1.5 }] })).toBe(false);
    expect(bad({ date: '2026-02-30', reason: 'r', items: [line] })).toBe(false);
    expect(bad({ date: '2026-12-05', reason: 'r', items: [line], extra: 1 })).toBe(false);
  });
});

describe('credit note rules', () => {
  const today = '2026-12-20';
  const note = (amount: number, gstRate: 0 | 5 | 12 | 18 | 28 = 18, date = '2026-12-05') => ({
    date,
    items: [{ description: 'Credit', amount, gstRate }],
  });
  const check = (inv: Invoice, n: ReturnType<typeof note>) => checkCreditNote(inv, balanceDue(inv), n, today);

  it('accepts a credit within the invoice', () => {
    expect(check(invoice(), note(100_000))).toBeNull();
    expect(check(invoice(), note(50_000, 5))).toBeNull();
  });

  it('only credits sent invoices with money owed', () => {
    expect(check(invoice({ state: 'draft' }), note(100))?.field).toBe('invoice');
    expect(check(invoice({ state: 'cancelled' }), note(100))?.message).toMatch(/cancelled/);
    const paid = invoice({ payments: [{ date: '2026-12-02', amount: 170_500 }] });
    expect(check(paid, note(100))).toEqual({
      field: 'invoice',
      message: 'Nothing is owed on this invoice, so there is nothing left to credit',
    });
  });

  it('keeps the date between the invoice date and today', () => {
    expect(check(invoice(), note(100, 18, '2026-11-30'))?.field).toBe('date');
    expect(check(invoice(), note(100, 18, '2026-12-21'))?.message).toMatch(/future/);
    expect(check(invoice(), note(100, 18, today))).toBeNull();
  });

  it('only uses rates on the invoice, up to what is left at each rate', () => {
    expect(check(invoice(), note(100, 12))).toEqual({ field: 'items', message: 'The invoice has no items at 12% GST' });
    expect(check(invoice(), note(100_001))?.message).toMatch(/left before GST on the 18% items/);
    const earlier = invoice({ credits: [note(60_000, 18, '2026-12-03')] });
    expect(check(earlier, note(40_000))).toBeNull();
    expect(check(earlier, note(40_001))?.message).toContain('₹400.00');
  });

  it('never credits more than the balance due', () => {
    // ₹1,000 at 18% is ₹1,180; only ₹1,000 is owed after the payment.
    const part = invoice({ payments: [{ date: '2026-12-02', amount: 70_500 }] });
    expect(check(part, note(100_000))?.message).toMatch(/more than the balance due of ₹1,000.00/);
    expect(check(part, note(84_745))).toBeNull();
  });
});

it('adds GST to a stored credit note for the API', () => {
  const record = creditNoteRecord(
    {
      id: 'c1',
      number: 'CN-0001',
      date: '2026-12-05',
      reason: 'Returned',
      items: [{ description: 'Chairs', amount: 10_000, gstRate: 18 }],
      createdBy: 'Asha',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    'inter_state',
  );
  expect(record.items[0]?.totals.igst).toBe(1_800);
  expect(record.totals.total).toBe(11_800);
});
