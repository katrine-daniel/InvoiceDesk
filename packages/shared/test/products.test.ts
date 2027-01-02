import { describe, expect, it } from 'vitest';
import {
  createProductSchema,
  listProductsQuerySchema,
  productCodeProblem,
  productItem,
  updateProductSchema,
} from '../src';

describe('HSN and SAC codes', () => {
  it('accepts 4, 6 or 8 digit HSN codes for goods', () => {
    expect(productCodeProblem('goods', '6109')).toBeNull();
    expect(productCodeProblem('goods', '610910')).toBeNull();
    expect(productCodeProblem('goods', '61091000')).toBeNull();
    expect(productCodeProblem('goods', '61091')).toMatch(/4, 6 or 8/);
    expect(productCodeProblem('goods', '61-09')).toMatch(/digits only/);
    expect(productCodeProblem('goods', '998314')).toMatch(/SAC/);
  });

  it('accepts 6 digit SACs starting with 99 for services', () => {
    expect(productCodeProblem('service', '998314')).toBeNull();
    expect(productCodeProblem('service', '6109')).toMatch(/starts with 99/);
    expect(productCodeProblem('service', '9983')).toMatch(/6 digits/);
  });
});

describe('product requests', () => {
  const body = { name: 'Cotton kurta', kind: 'goods', code: '6109', unit: 'pcs', unitPrice: 85_000, gstRate: 5 };

  it('accepts a product and treats empty code and unit as not given', () => {
    expect(createProductSchema.parse(body)).toEqual(body);
    expect(createProductSchema.parse({ ...body, code: '', unit: ' ' })).toEqual({
      name: 'Cotton kurta',
      kind: 'goods',
      unitPrice: 85_000,
      gstRate: 5,
    });
  });

  it('reports a code that does not fit the kind on the code field', () => {
    const result = createProductSchema.safeParse({ ...body, kind: 'service' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
      ['code', 'A SAC has 6 digits and starts with 99'],
    ]);
  });

  it('rejects odd prices and GST rates', () => {
    expect(createProductSchema.safeParse({ ...body, unitPrice: 10.5 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...body, gstRate: 15 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...body, extra: true }).success).toBe(false);
  });

  it('takes any field on update and null to clear the code', () => {
    expect(updateProductSchema.parse({ code: null })).toEqual({ code: null });
    expect(updateProductSchema.safeParse({}).success).toBe(false);
  });

  it('lists up to 200 at a time for the picker', () => {
    expect(listProductsQuerySchema.parse({ pageSize: '200', kind: 'service' })).toMatchObject({
      pageSize: 200,
      kind: 'service',
    });
    expect(listProductsQuerySchema.safeParse({ pageSize: '201' }).success).toBe(false);
  });
});

describe('items from products', () => {
  it('fills one unit at the product price and GST rate', () => {
    expect(productItem({ name: 'Alteration', unitPrice: 30_000, gstRate: 18 })).toEqual({
      description: 'Alteration',
      quantity: 1,
      unitPrice: 30_000,
      gstRate: 18,
      discount: 0,
    });
  });
});
