import { describe, expect, it } from 'vitest';
import {
  createQuotationSchema,
  formatQuotationNumber,
  listQuotationsQuerySchema,
  queryQuotationViews,
  quotationActionProblem,
  quotationStatus,
  quotationView,
  updateQuotationSchema,
  type Quotation,
} from '../src';

const quotation = (over: Partial<Quotation> = {}): Quotation => ({
  id: 'q1',
  number: 'QUO-0001',
  customerId: 'c1',
  customerName: 'Patil Boutique',
  issueDate: '2026-12-01',
  validUntil: '2026-12-31',
  supplyType: 'inter_state',
  state: 'sent',
  // ₹1,000 at 18% across states: ₹180 IGST.
  items: [{ description: 'Shop sign', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
  invoiceId: null,
  ...over,
});

describe('quotation numbers and status', () => {
  it('numbers quotations QUO-0001 onwards', () => {
    expect(formatQuotationNumber(7)).toBe('QUO-0007');
    expect(() => formatQuotationNumber(1.5)).toThrow(RangeError);
  });

  it('shows a sent quotation as expired after its last valid day only', () => {
    expect(quotationStatus(quotation(), '2026-12-31')).toBe('sent');
    expect(quotationStatus(quotation(), '2027-01-01')).toBe('expired');
    expect(quotationStatus(quotation({ state: 'accepted' }), '2027-02-01')).toBe('accepted');
    expect(quotationStatus(quotation({ state: 'draft' }), '2027-02-01')).toBe('draft');
  });

  it('works out the totals for a view', () => {
    const view = quotationView(quotation(), '2026-12-15');
    expect(view.totals).toMatchObject({ taxable: 100_000, igst: 18_000, total: 118_000 });
    expect(view.status).toBe('sent');
  });
});

describe('quotation actions', () => {
  const today = '2026-12-15';
  it('allows each action only in its states', () => {
    expect(quotationActionProblem(quotation({ state: 'draft' }), 'edit', today)).toBeNull();
    expect(quotationActionProblem(quotation({ state: 'draft' }), 'send', today)).toBeNull();
    expect(quotationActionProblem(quotation(), 'edit', today)).toBe('A quotation that is sent cannot be edited');
    expect(quotationActionProblem(quotation(), 'accept', today)).toBeNull();
    expect(quotationActionProblem(quotation({ state: 'accepted' }), 'convert', today)).toBeNull();
    expect(quotationActionProblem(quotation({ state: 'declined' }), 'convert', today)).toMatch(/declined cannot be/);
    expect(quotationActionProblem(quotation({ state: 'converted' }), 'convert', today)).toBe(
      'This quotation was already converted into an invoice',
    );
  });

  it('refuses to accept or convert an expired quotation, but lets it be declined', () => {
    const late = '2027-01-02';
    expect(quotationActionProblem(quotation(), 'accept', late)).toBe('This quotation expired on 2026-12-31');
    expect(quotationActionProblem(quotation(), 'convert', late)).toMatch(/expired/);
    expect(quotationActionProblem(quotation(), 'decline', late)).toBeNull();
    // Once accepted it stays open for conversion, whatever the date.
    expect(quotationActionProblem(quotation({ state: 'accepted' }), 'convert', late)).toBeNull();
  });
});

describe('quotation requests', () => {
  const body = {
    customerId: 'c1',
    issueDate: '2026-12-01',
    validUntil: '2026-12-31',
    items: [{ description: 'Sign', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  };

  it('accepts a quotation and defaults item discounts', () => {
    const parsed = createQuotationSchema.parse({ ...body, notes: '' });
    expect(parsed.items[0]?.discount).toBe(0);
    expect(parsed.notes).toBeUndefined();
  });

  it('refuses a validity before the date, no items and unknown fields', () => {
    const before = createQuotationSchema.safeParse({ ...body, validUntil: '2026-11-30' });
    expect(before.error?.issues[0]).toMatchObject({ path: ['validUntil'] });
    expect(createQuotationSchema.safeParse({ ...body, items: [] }).success).toBe(false);
    expect(createQuotationSchema.safeParse({ ...body, dueDate: '2026-12-31' }).success).toBe(false);
    expect(updateQuotationSchema.safeParse({}).success).toBe(false);
    expect(updateQuotationSchema.parse({ notes: 'Prices include fitting' })).toEqual({
      notes: 'Prices include fitting',
    });
  });

  it('filters by status and search, newest first', () => {
    const today = '2027-01-05';
    const views = [
      quotation({ id: 'a', number: 'QUO-0001', issueDate: '2026-12-01' }),
      quotation({ id: 'b', number: 'QUO-0002', issueDate: '2026-12-20', validUntil: '2027-01-20' }),
      quotation({ id: 'c', number: 'QUO-0010', issueDate: '2026-12-20', customerName: 'Mehta Stores', state: 'draft' }),
    ].map((q) => quotationView(q, today));
    const all = queryQuotationViews(views, listQuotationsQuerySchema.parse({}));
    expect(all.data.map((v) => v.number)).toEqual(['QUO-0010', 'QUO-0002', 'QUO-0001']);
    const expired = queryQuotationViews(views, listQuotationsQuerySchema.parse({ status: 'expired' }));
    expect(expired.data.map((v) => v.id)).toEqual(['a']);
    const search = queryQuotationViews(views, listQuotationsQuerySchema.parse({ search: 'mehta', pageSize: '1' }));
    expect(search).toMatchObject({ total: 1, totalPages: 1, data: [{ id: 'c' }] });
    expect(listQuotationsQuerySchema.safeParse({ status: 'paid' }).success).toBe(false);
  });
});
