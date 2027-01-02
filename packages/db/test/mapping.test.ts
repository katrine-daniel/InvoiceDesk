import { balanceDue, invoiceStatus, invoiceTotals } from '@invoicedesk/shared';
import { Prisma } from '../src/generated/prisma/client';
import { describe, expect, it } from 'vitest';
import {
  fromISODate,
  toCoreExpense,
  toCoreInvoice,
  toCoreProduct,
  toCoreQuotation,
  toCoreRecurringInvoice,
  toISODate,
  type InvoiceWithDetails,
} from '../src/mapping';

function row(overrides: Partial<InvoiceWithDetails> = {}): InvoiceWithDetails {
  return {
    id: 'inv_1',
    businessId: 'biz_1',
    customerId: 'cus_1',
    number: 'INV-2026-001',
    issueDate: fromISODate('2026-12-01'),
    dueDate: fromISODate('2026-12-15'),
    supplyType: 'intra_state',
    state: 'sent',
    notes: null,
    recurringInvoiceId: null,
    recurringDate: null,
    createdAt: new Date('2026-12-01T05:00:00Z'),
    updatedAt: new Date('2026-12-01T05:00:00Z'),
    customer: { name: 'Gupta Hardware' },
    items: [
      {
        position: 2,
        description: 'Installation',
        quantity: new Prisma.Decimal('1'),
        unitPrice: 50_000,
        gstRate: 18,
        discount: 0,
      },
      {
        position: 1,
        description: 'Steel rod (kg)',
        quantity: new Prisma.Decimal('12.5'),
        unitPrice: 8_000,
        gstRate: 18,
        discount: 5_000,
      },
    ],
    payments: [{ date: fromISODate('2026-12-05'), amount: 50_000 }],
    creditNotes: [],
    ...overrides,
  };
}

describe('dates', () => {
  it('round-trips a DATE column without shifting the day', () => {
    expect(toISODate(fromISODate('2026-12-31'))).toBe('2026-12-31');
  });
});

describe('toCoreInvoice', () => {
  it('produces the shape the invoice rules expect', () => {
    const inv = toCoreInvoice(row());
    expect(inv).toMatchObject({
      number: 'INV-2026-001',
      customerId: 'cus_1',
      customerName: 'Gupta Hardware',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      payments: [{ date: '2026-12-05', amount: 50_000 }],
    });
    // Items come back in printed order, with decimal quantities as numbers and their discounts.
    expect(inv.items.map((i) => [i.description, i.quantity, i.discount])).toEqual([
      ['Steel rod (kg)', 12.5, 5_000],
      ['Installation', 1, 0],
    ]);
    // 12.5 x ₹80 − ₹50 + ₹500 = ₹1,450 taxable, + 18% = ₹1,711
    expect(invoiceTotals(inv.items, inv.supplyType).total).toBe(171_100);
    expect(invoiceStatus(inv, '2026-12-10')).toBe('partially_paid');
  });

  it('maps credit notes with their lines in printed order and lowers the balance', () => {
    const inv = toCoreInvoice(
      row({
        creditNotes: [
          {
            id: 'cn_1',
            number: 'CN-0001',
            date: fromISODate('2026-12-06'),
            items: [
              { position: 2, description: 'Labour', amount: 10_000, gstRate: 18 },
              { position: 1, description: 'Rods returned', amount: 20_000, gstRate: 18 },
            ],
          },
        ],
      }),
    );
    expect(inv.credits).toEqual([
      {
        id: 'cn_1',
        number: 'CN-0001',
        date: '2026-12-06',
        items: [
          { description: 'Rods returned', amount: 20_000, gstRate: 18 },
          { description: 'Labour', amount: 10_000, gstRate: 18 },
        ],
      },
    ]);
    // ₹1,711 − ₹500 paid − ₹354 credited
    expect(balanceDue(inv)).toBe(171_100 - 50_000 - 35_400);
  });

  it('refuses a GST rate that is not a slab', () => {
    const bad = row({
      items: [
        { position: 1, description: 'x', quantity: new Prisma.Decimal(1), unitPrice: 100, gstRate: 15, discount: 0 },
      ],
    });
    expect(() => toCoreInvoice(bad)).toThrow(/15%/);
  });
});

describe('toCoreQuotation', () => {
  it('maps dates, items in printed order and the converted invoice', () => {
    const q = toCoreQuotation({
      id: 'q_1',
      businessId: 'biz_1',
      customerId: 'cus_1',
      number: 'QUO-0001',
      issueDate: fromISODate('2026-12-01'),
      validUntil: fromISODate('2026-12-31'),
      supplyType: 'inter_state',
      state: 'converted',
      notes: null,
      invoiceId: 'inv_9',
      createdAt: new Date('2026-12-01T05:00:00Z'),
      updatedAt: new Date('2026-12-01T05:00:00Z'),
      customer: { name: 'Gupta Hardware' },
      items: [
        { position: 2, description: 'B', quantity: new Prisma.Decimal('2.5'), unitPrice: 100, gstRate: 5, discount: 0 },
        { position: 1, description: 'A', quantity: new Prisma.Decimal('1'), unitPrice: 200, gstRate: 18, discount: 10 },
      ],
    });
    expect(q).toMatchObject({
      validUntil: '2026-12-31',
      state: 'converted',
      invoiceId: 'inv_9',
      customerName: 'Gupta Hardware',
    });
    expect(q.items.map((i) => [i.description, i.quantity])).toEqual([
      ['A', 1],
      ['B', 2.5],
    ]);
  });
});

describe('toCoreRecurringInvoice', () => {
  const row = {
    id: 'r_1',
    businessId: 'biz_1',
    customerId: 'cus_1',
    frequency: 'monthly' as const,
    startDate: fromISODate('2027-01-31'),
    endDate: null,
    dueInDays: 10,
    supplyType: 'intra_state' as const,
    notes: null,
    paused: false,
    nextDate: fromISODate('2027-02-28'),
    lastDate: fromISODate('2027-01-31'),
    createdAt: new Date('2027-01-01T05:00:00Z'),
    updatedAt: new Date('2027-01-01T05:00:00Z'),
    customer: { name: 'Gupta Hardware' },
    items: [
      { position: 2, description: 'B', quantity: new Prisma.Decimal('2'), unitPrice: 100, gstRate: 5, discount: 0 },
      { position: 1, description: 'A', quantity: new Prisma.Decimal('1'), unitPrice: 200, gstRate: 18, discount: 0 },
    ],
  };

  it('maps dates, empty dates as null and items in printed order', () => {
    const r = toCoreRecurringInvoice(row);
    expect(r).toMatchObject({
      frequency: 'monthly',
      startDate: '2027-01-31',
      endDate: null,
      nextDate: '2027-02-28',
      lastDate: '2027-01-31',
      customerName: 'Gupta Hardware',
    });
    expect(r.items.map((i) => i.description)).toEqual(['A', 'B']);
    expect(toCoreRecurringInvoice({ ...row, nextDate: null, lastDate: null }).nextDate).toBeNull();
  });
});

describe('toCoreProduct', () => {
  it('keeps the fields and checks the GST rate', () => {
    const row = { id: 'p_1', name: 'Kurta', kind: 'goods' as const, code: '6109', unit: 'pcs', unitPrice: 85_000 };
    expect(toCoreProduct({ ...row, gstRate: 5 })).toEqual({ ...row, gstRate: 5 });
    expect(() => toCoreProduct({ ...row, gstRate: 7 })).toThrow(/7%/);
  });
});

describe('toCoreExpense', () => {
  it('turns the date back into YYYY-MM-DD', () => {
    const row = {
      id: 'e_1',
      category: 'rent' as const,
      amount: 25_000_00,
      method: 'bank_transfer' as const,
      payee: null,
      description: 'December rent',
    };
    expect(toCoreExpense({ ...row, date: fromISODate('2026-12-01') })).toEqual({ ...row, date: '2026-12-01' });
  });
});
