import type { InvoiceDetail } from '@invoicedesk/shared';
import { describe, expect, it } from 'vitest';
import {
  customerFormValues,
  invoiceFormValues,
  invoiceToFormValues,
  parseCustomerForm,
  parseInvoiceForm,
} from '../lib/forms';

function invoiceForm(rows: [string, string, string, string, string][], extra: Record<string, string> = {}) {
  const form = new FormData();
  const fields = { customerId: 'cus_1', issueDate: '2026-12-16', dueDate: '2026-12-31', notes: '', ...extra };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  for (const [description, quantity, unitPrice, gstRate, discount] of rows) {
    form.append('item.description', description);
    form.append('item.quantity', quantity);
    form.append('item.unitPrice', unitPrice);
    form.append('item.gstRate', gstRate);
    form.append('item.discount', discount);
  }
  return form;
}

describe('invoice form', () => {
  it('turns typed rupees into paise and keeps rows in order', () => {
    const values = invoiceFormValues(
      invoiceForm([
        ['Flex banner', '2', '1,250.50', '18', '100'],
        ['', '1', '', '18', ''],
        ['Vinyl (sq ft)', '12.5', '₹ 90', '12', ''],
      ]),
    );
    expect(values.items).toHaveLength(2);
    const parsed = parseInvoiceForm(values);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.items).toEqual([
        { description: 'Flex banner', quantity: 2, unitPrice: 125_050, gstRate: 18, discount: 10_000 },
        { description: 'Vinyl (sq ft)', quantity: 12.5, unitPrice: 9_000, gstRate: 12, discount: 0 },
      ]);
      expect(parsed.data.notes).toBeUndefined();
    }
  });

  it('reports each bad field against its row', () => {
    // (The due-date check runs once the fields themselves are valid, as in the API.)
    const parsed = parseInvoiceForm(
      invoiceFormValues(
        invoiceForm([['Banner', 'two', '12.345', '18', '5000']], { customerId: '', dueDate: '2026-12-01' }),
      ),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(Object.keys(parsed.errors).sort()).toEqual(['customerId', 'items.0.quantity', 'items.0.unitPrice']);
    }
  });

  it('asks for at least one item', () => {
    const parsed = parseInvoiceForm(invoiceFormValues(invoiceForm([])));
    expect(parsed.ok || parsed.errors.items).toBe('Add at least one item');
  });

  it('fills the edit form from a stored invoice', () => {
    const detail = {
      customer: { id: 'cus_1' },
      issueDate: '2026-12-16',
      dueDate: '2026-12-31',
      notes: null,
      items: [{ description: 'Banner', quantity: 2, unitPrice: 125_050, gstRate: 18, discount: 0 }],
    } as unknown as InvoiceDetail;
    expect(invoiceToFormValues(detail)).toEqual({
      customerId: 'cus_1',
      issueDate: '2026-12-16',
      dueDate: '2026-12-31',
      notes: '',
      items: [{ description: 'Banner', quantity: '2', unitPrice: '1250.50', gstRate: '18', discount: '' }],
    });
  });
});

describe('customer form', () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return customerFormValues(f);
  };

  it('leaves empty fields out of a new customer', () => {
    const parsed = parseCustomerForm(form({ name: 'Mehta Clinic', stateCode: '06', email: '' }), 'create');
    expect(parsed).toEqual({ ok: true, data: { name: 'Mehta Clinic', stateCode: '06' } });
  });

  it('clears emptied fields on an edit', () => {
    const parsed = parseCustomerForm(form({ name: 'Mehta Clinic', stateCode: '06', phone: '' }), 'update');
    expect(parsed).toEqual({
      ok: true,
      data: { name: 'Mehta Clinic', stateCode: '06', email: null, phone: null, gstin: null, address: null },
    });
  });

  it('shows validation errors', () => {
    const parsed = parseCustomerForm(form({ name: '', stateCode: '07', gstin: '06AAAAA0000A1Z5' }), 'create');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(['gstin', 'name']);
  });
});
