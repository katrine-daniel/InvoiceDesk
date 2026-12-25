import { describe, expect, it } from 'vitest';
import { confirmMatchSchema, mentionsInvoiceNumber, suggestMatches, type OpenInvoice } from '../src';

const invoice = (over: Partial<OpenInvoice>): OpenInvoice => ({
  id: 'inv_1',
  number: 'INV-0001',
  customerName: 'Sharma Traders Pvt Ltd',
  issueDate: '2026-11-01',
  dueDate: '2026-11-30',
  balanceDue: 11800_00,
  ...over,
});
const line = (over: Partial<Parameters<typeof suggestMatches>[0]> = {}) => ({
  date: '2026-12-02',
  amount: 11800_00,
  description: 'NEFT CR SHARMA TRADERS',
  reference: null,
  ...over,
});

describe('mentionsInvoiceNumber', () => {
  it('ignores case, spaces and punctuation', () => {
    expect(mentionsInvoiceNumber('neft/inv 0001/sharma', 'INV-0001')).toBe(true);
    expect(mentionsInvoiceNumber('UPI-INV0001', 'INV-0001')).toBe(true);
  });
  it('does not match the start of a longer number', () => {
    expect(mentionsInvoiceNumber('INV-00012', 'INV-0001')).toBe(false);
    expect(mentionsInvoiceNumber('INV-00012 and INV-0001', 'INV-0001')).toBe(true);
  });
  it('ignores numbers too short to be meaningful', () => {
    expect(mentionsInvoiceNumber('paid 12', '12')).toBe(false);
  });
});

describe('suggestMatches', () => {
  it('ranks an invoice named in the reference above one with only the same amount', () => {
    const named = invoice({ id: 'a', number: 'INV-0007', customerName: 'Gupta & Sons' });
    const sameAmount = invoice({ id: 'b', number: 'INV-0008', customerName: 'Mehta Exports' });
    const result = suggestMatches(line({ description: 'IMPS', reference: 'INV0007' }), [sameAmount, named]);
    expect(result.map((s) => s.invoiceId)).toEqual(['a', 'b']);
    expect(result[0]!.reasons).toContain('Invoice number in the bank line');
    expect(result[0]!.score).toBe(95);
    expect(result[1]!.score).toBe(35);
  });

  it('suggests a part payment only when the line names the invoice or the customer and amount fit', () => {
    const part = line({ amount: 5000_00, description: 'NEFT CR SHARMA TRADERS' });
    expect(suggestMatches(part, [invoice({})])).toEqual([]);
    const named = suggestMatches({ ...part, reference: 'INV-0001' }, [invoice({})]);
    expect(named[0]!.reasons).toEqual([
      'Invoice number in the bank line',
      'Part payment of the balance',
      'Customer name in the description',
      'Paid within 30 days of the due date',
    ]);
  });

  it('skips invoices the line cannot pay', () => {
    expect(suggestMatches(line({ amount: 20000_00 }), [invoice({})])).toEqual([]);
    expect(suggestMatches(line({ date: '2026-10-31' }), [invoice({})])).toEqual([]);
    expect(suggestMatches(line(), [invoice({ balanceDue: 0 })])).toEqual([]);
    expect(suggestMatches(line({ amount: -11800_00 }), [invoice({})])).toEqual([]);
  });

  it('breaks ties by the earliest due date and keeps at most the limit', () => {
    const invoices = ['2026-12-20', '2026-11-25', '2026-12-10', '2026-12-01'].map((dueDate, i) =>
      invoice({ id: `i${i}`, number: `INV-10${i}`, customerName: 'Other', dueDate }),
    );
    expect(suggestMatches(line(), invoices).map((s) => s.invoiceId)).toEqual(['i1', 'i3', 'i2']);
    expect(suggestMatches(line(), invoices, 1)).toHaveLength(1);
  });

  it('does not count common company words as a name match', () => {
    const [s] = suggestMatches(line({ description: 'NEFT PVT LTD' }), [invoice({})]);
    expect(s!.reasons).not.toContain('Customer name in the description');
  });
});

describe('confirmMatchSchema', () => {
  it('needs an invoice id', () => {
    expect(confirmMatchSchema.safeParse({ invoiceId: 'inv_1' }).success).toBe(true);
    expect(confirmMatchSchema.safeParse({ invoiceId: ' ' }).success).toBe(false);
    expect(confirmMatchSchema.safeParse({ invoiceId: 'a', extra: 1 }).success).toBe(false);
  });
});
