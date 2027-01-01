import { describe, expect, it } from 'vitest';
import { buildCustomerStatement, statementQuerySchema, statementRange, type Invoice } from '../src';

const customer = { id: 'c1', name: 'Sharma Traders' };

// ₹1,000 at 18% within the state: ₹1,180.
const invoice = (over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-1',
  customerName: customer.name,
  issueDate: '2026-12-05',
  dueDate: '2026-12-20',
  supplyType: 'intra_state',
  state: 'sent',
  items: [{ description: 'Board', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  payments: [],
  ...over,
});

const build = (invoices: Invoice[], from = '2026-12-01', to = '2026-12-31') =>
  buildCustomerStatement({ from, to, customer, invoices });

describe('buildCustomerStatement', () => {
  it('lists invoices and payments in the period with a running balance', () => {
    const s = build([
      invoice({ number: 'INV-1', issueDate: '2026-12-05', payments: [{ date: '2026-12-10', amount: 50_000 }] }),
      invoice({ number: 'INV-2', issueDate: '2026-12-08' }),
    ]);
    expect(s.openingBalance).toBe(0);
    expect(s.entries.map((e) => [e.date, e.kind, e.invoiceNumber, e.debit, e.credit, e.balance])).toEqual([
      ['2026-12-05', 'invoice', 'INV-1', 118_000, 0, 118_000],
      ['2026-12-08', 'invoice', 'INV-2', 118_000, 0, 236_000],
      ['2026-12-10', 'payment', 'INV-1', 0, 50_000, 186_000],
    ]);
    expect(s).toMatchObject({ totalInvoiced: 236_000, totalReceived: 50_000, closingBalance: 186_000 });
  });

  it('brings forward invoices and payments from before the period', () => {
    const s = build([
      invoice({
        number: 'INV-1',
        issueDate: '2026-11-02',
        payments: [
          { date: '2026-11-20', amount: 18_000 },
          { date: '2026-12-03', amount: 100_000 },
        ],
      }),
    ]);
    expect(s.openingBalance).toBe(100_000);
    expect(s.entries).toEqual([
      expect.objectContaining({ date: '2026-12-03', kind: 'payment', credit: 100_000, balance: 0 }),
    ]);
    expect(s.closingBalance).toBe(0);
  });

  it('leaves out drafts, cancelled invoices and anything after the period', () => {
    const s = build([
      invoice({ number: 'INV-1', state: 'draft' }),
      invoice({ number: 'INV-2', state: 'cancelled' }),
      invoice({ number: 'INV-3', issueDate: '2027-01-02' }),
      invoice({ number: 'INV-4', issueDate: '2026-12-20', payments: [{ date: '2027-01-05', amount: 118_000 }] }),
    ]);
    expect(s.entries.map((e) => e.invoiceNumber)).toEqual(['INV-4']);
    expect(s.closingBalance).toBe(118_000);
  });

  it('puts an invoice before a payment on the same day and orders numbers naturally', () => {
    const s = build([
      invoice({ number: 'INV-10', issueDate: '2026-12-05' }),
      invoice({ number: 'INV-9', issueDate: '2026-12-05', payments: [{ date: '2026-12-05', amount: 118_000 }] }),
    ]);
    expect(s.entries.map((e) => `${e.kind} ${e.invoiceNumber}`)).toEqual([
      'invoice INV-9',
      'invoice INV-10',
      'payment INV-9',
    ]);
  });

  it('counts the first and last day of the period as inside it', () => {
    const s = build([
      invoice({ number: 'INV-1', issueDate: '2026-12-01', payments: [{ date: '2026-12-31', amount: 1_000 }] }),
    ]);
    expect(s.openingBalance).toBe(0);
    expect(s.entries).toHaveLength(2);
    expect(s.closingBalance).toBe(117_000);
  });

  it('lists credit notes as credits between the invoice and its payments, and brings earlier ones forward', () => {
    const s = build([
      invoice({
        number: 'INV-1',
        issueDate: '2026-11-10',
        credits: [
          { number: 'CN-0001', date: '2026-11-15', items: [{ description: 'x', amount: 10_000, gstRate: 18 }] },
        ],
      }),
      invoice({
        number: 'INV-2',
        issueDate: '2026-12-05',
        payments: [{ date: '2026-12-05', amount: 50_000 }],
        credits: [
          { number: 'CN-0002', date: '2026-12-05', items: [{ description: 'y', amount: 20_000, gstRate: 18 }] },
        ],
      }),
    ]);
    expect(s.openingBalance).toBe(118_000 - 11_800);
    expect(s.entries.map((e) => [e.kind, e.creditNoteNumber, e.credit, e.balance])).toEqual([
      ['invoice', undefined, 0, 224_200],
      ['credit_note', 'CN-0002', 23_600, 200_600],
      ['payment', undefined, 50_000, 150_600],
    ]);
    expect(s).toMatchObject({ totalInvoiced: 118_000, totalCredited: 23_600, totalReceived: 50_000 });
    expect(s.closingBalance).toBe(150_600);
  });

  it('gives an empty ledger with the opening balance carried to the close', () => {
    const s = build([invoice({ number: 'INV-1', issueDate: '2026-10-01' })]);
    expect(s).toMatchObject({ openingBalance: 118_000, entries: [], closingBalance: 118_000 });
  });
});

describe('statementQuerySchema and statementRange', () => {
  it('defaults to the financial year so far', () => {
    expect(statementRange({}, '2026-12-31')).toEqual({ from: '2026-04-01', to: '2026-12-31' });
    expect(statementRange({}, '2027-02-10')).toEqual({ from: '2026-04-01', to: '2027-02-10' });
    expect(statementRange({}, '2027-04-01')).toEqual({ from: '2027-04-01', to: '2027-04-01' });
  });

  it('uses a given range', () => {
    const q = statementQuerySchema.parse({ from: '2026-01-01', to: '2026-06-30' });
    expect(statementRange(q, '2026-12-31')).toEqual({ from: '2026-01-01', to: '2026-06-30' });
  });

  it('refuses half a range, a reversed range, bad dates and more than two years', () => {
    expect(statementQuerySchema.safeParse({ from: '2026-01-01' }).success).toBe(false);
    expect(statementQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
    expect(statementQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(false);
    expect(statementQuerySchema.safeParse({ from: '2024-01-01', to: '2026-01-02' }).success).toBe(false);
    expect(statementQuerySchema.safeParse({ from: '2024-06-01', to: '2026-05-31' }).success).toBe(true);
    expect(statementQuerySchema.safeParse({ month: '2026-01' }).success).toBe(false);
  });
});
