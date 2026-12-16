import { describe, expect, it } from 'vitest';
import {
  canDo,
  createCustomerSchema,
  createInvoiceSchema,
  fieldErrors,
  formatInvoiceNumber,
  invoiceTotals,
  invoiceView,
  itemViews,
  lineTax,
  listInvoicesQuerySchema,
  paginate,
  previewTotals,
  queryInvoiceViews,
  supplyTypeFor,
  updateCustomerSchema,
  updateInvoiceSchema,
  type Invoice,
  type InvoiceView,
} from '../src';

const item = { description: 'Flex banner', quantity: 2, unitPrice: 50_000, gstRate: 18 as const };
const draft = { customerId: 'cus_1', issueDate: '2026-12-16', dueDate: '2026-12-31', items: [item] };

describe('discounts and totals', () => {
  it('takes the discount off before GST', () => {
    // 2 × ₹500 = ₹1,000, less ₹100 = ₹900 taxable, + 18% = ₹1,062
    expect(lineTax({ ...item, discount: 10_000 }, 'intra_state')).toEqual({
      subtotal: 100_000,
      discount: 10_000,
      taxable: 90_000,
      cgst: 8_100,
      sgst: 8_100,
      igst: 0,
      total: 106_200,
    });
  });

  it('refuses a discount larger than the item or a negative one', () => {
    expect(() => lineTax({ ...item, discount: 100_001 }, 'intra_state')).toThrow(/Discount/);
    expect(() => lineTax({ ...item, discount: -1 }, 'intra_state')).toThrow(/Discount/);
  });

  it('adds up several items with different rates, discounts and IGST', () => {
    const totals = invoiceTotals(
      [
        { ...item, discount: 10_000 },
        { description: 'Design', quantity: 1, unitPrice: 30_000, gstRate: 5 as const },
        { description: 'Vinyl (sq ft)', quantity: 12.5, unitPrice: 9_000, gstRate: 12 as const },
      ],
      'inter_state',
    );
    // Taxable 90,000 + 30,000 + 112,500 = 232,500; IGST 16,200 + 1,500 + 13,500 = 31,200
    expect(totals).toEqual({
      subtotal: 242_500,
      discount: 10_000,
      taxable: 232_500,
      cgst: 0,
      sgst: 0,
      igst: 31_200,
      total: 263_700,
    });
  });

  it('numbers items and gives each its own tax', () => {
    const views = itemViews([item, { ...item, gstRate: 0 as const }], 'intra_state');
    expect(views.map((v) => [v.position, v.discount, v.totals.total])).toEqual([
      [1, 0, 118_000],
      [2, 0, 100_000],
    ]);
  });

  it('previews half-filled forms without throwing', () => {
    const totals = previewTotals([item, { description: 'Not priced yet', quantity: 1 }, {}], 'intra_state');
    expect(totals.total).toBe(118_000);
  });

  it('picks CGST + SGST within a state and IGST across states', () => {
    expect(supplyTypeFor('06', '06')).toBe('intra_state');
    expect(supplyTypeFor('06', '07')).toBe('inter_state');
  });
});

describe('invoice numbers and actions', () => {
  it('pads the running number', () => {
    expect(formatInvoiceNumber('INV', 7)).toBe('INV-0007');
    expect(formatInvoiceNumber('PNS/26', 12345)).toBe('PNS/26-12345');
    expect(() => formatInvoiceNumber('INV', 0)).toThrow();
  });

  it('allows editing and deleting drafts only, and cancelling drafts or sent invoices', () => {
    expect(canDo('edit', 'draft')).toBe(true);
    expect(canDo('edit', 'sent')).toBe(false);
    expect(canDo('delete', 'sent')).toBe(false);
    expect(canDo('send', 'draft')).toBe(true);
    expect(canDo('send', 'cancelled')).toBe(false);
    expect(canDo('cancel', 'sent')).toBe(true);
    expect(canDo('cancel', 'cancelled')).toBe(false);
  });
});

describe('customer validation', () => {
  it('accepts a customer and normalises optional fields', () => {
    const parsed = createCustomerSchema.parse({
      name: ' Sharma Traders ',
      stateCode: '06',
      gstin: '06aaaaa0000a1z5',
      email: '',
      phone: '+91 90000 00001',
    });
    expect(parsed).toMatchObject({ name: 'Sharma Traders', gstin: '06AAAAA0000A1Z5', phone: '+91 90000 00001' });
    expect(parsed.email).toBeUndefined();
  });

  it('refuses a GSTIN from another state, unknown fields and empty updates', () => {
    const wrongState = createCustomerSchema.safeParse({ name: 'X', stateCode: '07', gstin: '06AAAAA0000A1Z5' });
    expect(wrongState.success).toBe(false);
    if (!wrongState.success) expect(fieldErrors(wrongState.error)).toHaveProperty('gstin');
    expect(createCustomerSchema.safeParse({ name: 'X', stateCode: '07', businessId: 'b' }).success).toBe(false);
    expect(updateCustomerSchema.safeParse({}).success).toBe(false);
    expect(updateCustomerSchema.parse({ email: null })).toEqual({ email: null });
  });
});

describe('invoice validation', () => {
  it('accepts a draft and defaults the discount to zero', () => {
    const parsed = createInvoiceSchema.parse(draft);
    expect(parsed.items[0]).toMatchObject({ discount: 0 });
  });

  it('refuses impossible items and dates', () => {
    const bad = (patch: object) => createInvoiceSchema.safeParse({ ...draft, ...patch });
    const errors = (patch: object) => {
      const r = bad(patch);
      return r.success ? {} : fieldErrors(r.error);
    };
    expect(errors({ items: [] })).toHaveProperty('items');
    expect(errors({ items: [{ ...item, quantity: 0 }] })).toHaveProperty(['items.0.quantity']);
    expect(errors({ items: [{ ...item, quantity: 1.2345 }] })).toHaveProperty(['items.0.quantity']);
    expect(errors({ items: [{ ...item, unitPrice: 10.5 }] })).toHaveProperty(['items.0.unitPrice']);
    expect(errors({ items: [{ ...item, gstRate: 15 }] })).toHaveProperty(['items.0.gstRate']);
    expect(errors({ items: [{ ...item, discount: 100_001 }] })).toHaveProperty(['items.0.discount']);
    expect(errors({ dueDate: '2026-12-01' })).toHaveProperty('dueDate');
    expect(errors({ issueDate: '2026-02-30' })).toHaveProperty('issueDate');
    expect(errors({ number: 'INV-1' })).toHaveProperty('_');
  });

  it('accepts partial updates but not empty ones', () => {
    expect(updateInvoiceSchema.parse({ notes: 'Thanks!' })).toEqual({ notes: 'Thanks!' });
    expect(updateInvoiceSchema.safeParse({}).success).toBe(false);
  });

  it('reads list queries from strings with defaults', () => {
    expect(listInvoicesQuerySchema.parse({})).toMatchObject({
      page: 1,
      pageSize: 20,
      sort: 'issueDate',
      order: 'desc',
    });
    expect(listInvoicesQuerySchema.parse({ page: '3', pageSize: '5', status: '' })).toMatchObject({
      page: 3,
      pageSize: 5,
      status: undefined,
    });
    expect(listInvoicesQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(listInvoicesQuerySchema.safeParse({ status: 'late' }).success).toBe(false);
    expect(listInvoicesQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-01' }).success).toBe(false);
  });
});

describe('search, filters and pages', () => {
  const invoice = (n: number, customerName: string, issueDate: string, state: Invoice['state'] = 'sent'): Invoice => ({
    id: `i${n}`,
    number: `INV-${n}`,
    customerId: customerName === 'Gupta Hardware' ? 'cus_g' : 'cus_s',
    customerName,
    issueDate,
    dueDate: '2026-12-20',
    supplyType: 'intra_state',
    state,
    items: [{ ...item, quantity: n }],
    payments: [],
  });
  const views: InvoiceView[] = [
    invoice(9, 'Sharma Traders', '2026-12-01'),
    invoice(10, 'Gupta Hardware', '2026-12-05'),
    invoice(11, 'Sharma Traders', '2026-12-05', 'draft'),
    invoice(12, 'Gupta Hardware', '2026-12-10'),
  ].map((i) => invoiceView(i, '2026-12-15'));
  const query = (q: object) => queryInvoiceViews(views, listInvoicesQuerySchema.parse(q));
  const numbers = (q: object) => query(q).data.map((v) => v.number);

  it('sorts newest first with a natural-order tie-break', () => {
    expect(numbers({})).toEqual(['INV-12', 'INV-11', 'INV-10', 'INV-9']);
    expect(numbers({ sort: 'number', order: 'asc' })).toEqual(['INV-9', 'INV-10', 'INV-11', 'INV-12']);
    expect(numbers({ sort: 'total', order: 'desc' })).toEqual(['INV-12', 'INV-11', 'INV-10', 'INV-9']);
  });

  it('searches number and customer, and filters by status, customer and dates', () => {
    expect(numbers({ search: 'gupta' })).toEqual(['INV-12', 'INV-10']);
    expect(numbers({ search: 'inv-9' })).toEqual(['INV-9']);
    expect(numbers({ status: 'draft' })).toEqual(['INV-11']);
    expect(numbers({ customerId: 'cus_s' })).toEqual(['INV-11', 'INV-9']);
    expect(numbers({ from: '2026-12-05', to: '2026-12-05' })).toEqual(['INV-11', 'INV-10']);
  });

  it('pages through the results', () => {
    expect(query({ pageSize: '3', page: '2' })).toMatchObject({ page: 2, pageSize: 3, total: 4, totalPages: 2 });
    expect(numbers({ pageSize: '3', page: '2' })).toEqual(['INV-9']);
    expect(paginate([1, 2, 3], 5, 2)).toEqual({ data: [], page: 5, pageSize: 2, total: 3, totalPages: 2 });
  });
});
