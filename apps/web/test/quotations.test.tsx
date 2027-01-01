import { itemViews, quotationView, type QuotationDetail } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuotationStatusBadge, QuotationTable } from '../components/Quotations';
import { parseQuotationForm, quotationToFormValues } from '../lib/forms';

const row = { description: 'Shop sign', quantity: '1', unitPrice: '1,000', gstRate: '18', discount: '' };
const values = { customerId: 'cus_1', issueDate: '2026-12-16', dueDate: '2027-01-15', notes: '', items: [row] };

describe('the quotation form', () => {
  it('sends the second date as validUntil, in paise', () => {
    expect(parseQuotationForm(values)).toEqual({
      ok: true,
      data: {
        customerId: 'cus_1',
        issueDate: '2026-12-16',
        validUntil: '2027-01-15',
        items: [{ description: 'Shop sign', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
      },
    });
  });

  it('reports a validity before the date on the form field', () => {
    const result = parseQuotationForm({ ...values, dueDate: '2026-12-01' });
    expect(result).toEqual({ ok: false, errors: { dueDate: 'The quotation cannot expire before its date' } });
  });

  it('fills the edit form from a quotation', () => {
    const quotation = {
      ...quotationView(
        {
          id: 'q1',
          number: 'QUO-0001',
          customerId: 'cus_1',
          customerName: 'Patil Boutique',
          issueDate: '2026-12-16',
          validUntil: '2027-01-15',
          supplyType: 'intra_state',
          state: 'draft',
          items: [{ description: 'Shop sign', quantity: 2, unitPrice: 50_000, gstRate: 18, discount: 5_000 }],
          invoiceId: null,
        },
        '2026-12-20',
      ),
      customer: {
        id: 'cus_1',
        name: 'Patil Boutique',
        email: null,
        phone: null,
        gstin: null,
        stateCode: '27',
        address: null,
      },
      supplyType: 'intra_state',
      notes: 'Fitting included',
      items: itemViews(
        [{ description: 'Shop sign', quantity: 2, unitPrice: 50_000, gstRate: 18, discount: 5_000 }],
        'intra_state',
      ),
      invoiceNumber: null,
    } satisfies QuotationDetail;
    expect(quotationToFormValues(quotation)).toEqual({
      customerId: 'cus_1',
      issueDate: '2026-12-16',
      dueDate: '2027-01-15',
      notes: 'Fitting included',
      items: [{ description: 'Shop sign', quantity: '2', unitPrice: '500.00', gstRate: '18', discount: '50.00' }],
    });
  });
});

describe('quotation list', () => {
  it('links each quotation and shows its status and total', () => {
    const view = quotationView(
      {
        id: 'q1',
        number: 'QUO-0001',
        customerId: 'cus_1',
        customerName: 'Patil Boutique',
        issueDate: '2026-12-01',
        validUntil: '2026-12-10',
        supplyType: 'intra_state',
        state: 'sent',
        items: [{ description: 'Sign', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
        invoiceId: null,
      },
      '2026-12-20',
    );
    const html = renderToStaticMarkup(<QuotationTable quotations={[view]} empty="None" />);
    expect(html).toContain('href="/quotations/q1"');
    expect(html).toContain('Patil Boutique');
    expect(html).toContain('Expired');
    expect(html).toContain('₹1,180.00');
    expect(renderToStaticMarkup(<QuotationTable quotations={[]} empty="No quotations yet." />)).toContain(
      'No quotations yet.',
    );
    expect(renderToStaticMarkup(<QuotationStatusBadge status="converted" />)).toContain('Converted');
  });
});
