import { describe, expect, it } from 'vitest';
import { parseProductForm, productFormValues, productRow, productToFormValues } from '../lib/products';

const values = { name: 'Cotton kurta', kind: 'goods', code: '6109', unit: 'pcs', unitPrice: '850', gstRate: '5' };

describe('the product form', () => {
  it('reads the fields and sends the price in paise', () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    expect(productFormValues(form)).toEqual(values);
    expect(parseProductForm(values, 'create')).toEqual({
      ok: true,
      data: { name: 'Cotton kurta', kind: 'goods', code: '6109', unit: 'pcs', unitPrice: 85_000, gstRate: 5 },
    });
  });

  it('leaves out an empty code when adding and clears it when editing', () => {
    const empty = { ...values, code: '', unit: '' };
    const created = parseProductForm(empty, 'create');
    expect(created).toMatchObject({ ok: true, data: { code: undefined, unit: undefined } });
    expect(parseProductForm(empty, 'update')).toMatchObject({ ok: true, data: { code: null, unit: null } });
  });

  it('reports a code that does not fit the kind, and a missing price', () => {
    expect(parseProductForm({ ...values, kind: 'service' }, 'create')).toEqual({
      ok: false,
      errors: { code: 'A SAC has 6 digits and starts with 99' },
    });
    const noPrice = parseProductForm({ ...values, unitPrice: '' }, 'create');
    expect(noPrice.ok ? [] : Object.keys(noPrice.errors)).toEqual(['unitPrice']);
  });

  it('fills the edit form and an invoice row from a product', () => {
    const product = {
      id: 'p1',
      name: 'Alteration',
      kind: 'service' as const,
      code: null,
      unit: 'hour',
      unitPrice: 30_050,
      gstRate: 18 as const,
    };
    expect(productToFormValues(product)).toEqual({
      name: 'Alteration',
      kind: 'service',
      code: '',
      unit: 'hour',
      unitPrice: '300.50',
      gstRate: '18',
    });
    expect(productRow(product)).toEqual({
      description: 'Alteration',
      quantity: '1',
      unitPrice: '300.50',
      gstRate: '18',
      discount: '',
    });
  });
});
