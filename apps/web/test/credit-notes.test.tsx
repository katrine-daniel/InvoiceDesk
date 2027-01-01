import { creditNoteRecord, type InvoiceCreditNotes } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { defaultCreditNoteValues, invoiceRates, parseCreditNoteForm } from '../lib/credit-notes';

// The form posts to a server action; rendering only needs something to point at.
vi.mock('../app/invoices/actions', () => ({ issueCreditNoteAction: async () => {} }));

const { CreditNotesSection } = await import('../components/CreditNotes');

const values = { date: '2026-12-18', reason: 'Two chairs returned', description: '', amount: '1,000', gstRate: '18' };

describe('the credit note form', () => {
  it('turns rupees into paise and uses the reason when nothing else describes the line', () => {
    expect(parseCreditNoteForm(values)).toEqual({
      ok: true,
      data: {
        date: '2026-12-18',
        reason: 'Two chairs returned',
        items: [{ description: 'Two chairs returned', amount: 100_000, gstRate: 18 }],
      },
    });
    const described = parseCreditNoteForm({ ...values, description: '2 chairs' });
    expect(described.ok && described.data.items[0]?.description).toBe('2 chairs');
  });

  it('names errors by the form fields', () => {
    const result = parseCreditNoteForm({ ...values, reason: '', amount: '12.345', gstRate: '' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.amount).toMatch(/in rupees/);
    expect(result.errors.reason).toBe('Say why the credit note is issued');
    expect(result.errors.gstRate).toBe('Choose a GST rate');
  });

  it('offers only the invoice rates, highest first picked', () => {
    const rates = invoiceRates([{ gstRate: 18 }, { gstRate: 5 }, { gstRate: 18 }]);
    expect(rates).toEqual([5, 18]);
    expect(defaultCreditNoteValues('2026-12-18', rates)).toMatchObject({ date: '2026-12-18', gstRate: '18' });
  });
});

describe('CreditNotesSection', () => {
  const data = (balanceDue: number): InvoiceCreditNotes => ({
    invoiceId: 'inv_1',
    invoiceNumber: 'INV-0001',
    status: 'due',
    total: 118_000,
    credited: 23_600,
    amountPaid: 0,
    balanceDue,
    creditNotes: [
      creditNoteRecord(
        {
          id: 'cn_1',
          number: 'CN-0001',
          date: '2026-12-10',
          reason: 'Damaged board',
          items: [{ description: 'Board', amount: 20_000, gstRate: 18 }],
          createdBy: 'Asha',
          createdAt: '2026-12-10T06:00:00.000Z',
        },
        'intra_state',
      ),
    ],
  });
  const render = (balanceDue: number) =>
    renderToStaticMarkup(
      <CreditNotesSection
        invoiceId="inv_1"
        issueDate="2026-12-01"
        data={data(balanceDue)}
        rates={[5, 18]}
        today="2026-12-18"
      />,
    );

  it('lists credit notes with their GST and offers the form while money is owed', () => {
    const html = render(94_400);
    expect(html).toContain('CN-0001');
    expect(html).toContain('Damaged board');
    expect(html).toContain('by Asha');
    expect(html).toContain('₹36.00');
    expect(html).toContain('₹236.00');
    expect(html).toContain('Issue a credit note');
    expect(html).toContain('up to ₹944.00 with GST');
    expect(html).toContain('<option value="5">5%</option>');
    expect(html).toContain('min="2026-12-01"');
  });

  it('hides the form once nothing is owed', () => {
    expect(render(0)).not.toContain('Issue a credit note');
  });
});
