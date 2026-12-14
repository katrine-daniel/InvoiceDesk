import { invoiceStatus, invoiceTotals } from '@invoicedesk/shared';
import { Prisma } from '../src/generated/prisma/client';
import { describe, expect, it } from 'vitest';
import { fromISODate, toCoreInvoice, toISODate, type InvoiceWithDetails } from '../src/mapping';

function row(overrides: Partial<InvoiceWithDetails> = {}): InvoiceWithDetails {
  return {
    id: 'inv_1',
    businessId: 'biz_1',
    customerId: 'cus_1',
    number: 'INV-2026-001',
    issueDate: fromISODate('2026-12-01'),
    dueDate: fromISODate('2026-12-15'),
    supplyType: 'intra_state',
    state: 'issued',
    notes: null,
    createdAt: new Date('2026-12-01T05:00:00Z'),
    updatedAt: new Date('2026-12-01T05:00:00Z'),
    customer: { name: 'Gupta Hardware' },
    items: [
      { position: 2, description: 'Installation', quantity: new Prisma.Decimal('1'), unitPrice: 50_000, gstRate: 18 },
      {
        position: 1,
        description: 'Steel rod (kg)',
        quantity: new Prisma.Decimal('12.5'),
        unitPrice: 8_000,
        gstRate: 18,
      },
    ],
    payments: [{ date: fromISODate('2026-12-05'), amount: 50_000 }],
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
      customerName: 'Gupta Hardware',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      payments: [{ date: '2026-12-05', amount: 50_000 }],
    });
    // Lines come back in printed order, with decimal quantities as numbers.
    expect(inv.lines.map((l) => [l.description, l.quantity])).toEqual([
      ['Steel rod (kg)', 12.5],
      ['Installation', 1],
    ]);
    // 12.5 x ₹80 + ₹500 = ₹1,500 taxable, + 18% = ₹1,770
    expect(invoiceTotals(inv.lines, inv.supplyType).total).toBe(177_000);
    expect(invoiceStatus(inv, '2026-12-10')).toBe('partially_paid');
  });

  it('refuses a GST rate that is not a slab', () => {
    const bad = row({
      items: [{ position: 1, description: 'x', quantity: new Prisma.Decimal(1), unitPrice: 100, gstRate: 15 }],
    });
    expect(() => toCoreInvoice(bad)).toThrow(/15%/);
  });
});
