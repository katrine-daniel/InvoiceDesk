import {
  createProductSchema,
  fieldErrors,
  rupeesToPaise,
  type CreateProductInput,
  type Product,
} from '@invoicedesk/shared';
import type { ItemRow, Parsed } from './forms';

/** The product form as typed: the price in rupees. */
export const PRODUCT_FIELDS = ['name', 'kind', 'code', 'unit', 'unitPrice', 'gstRate'] as const;
export type ProductFormValues = Record<(typeof PRODUCT_FIELDS)[number], string>;

export const EMPTY_PRODUCT: ProductFormValues = {
  name: '',
  kind: 'goods',
  code: '',
  unit: '',
  unitPrice: '',
  gstRate: '18',
};

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export function productFormValues(form: FormData): ProductFormValues {
  return Object.fromEntries(PRODUCT_FIELDS.map((name) => [name, text(form, name)])) as ProductFormValues;
}

function paiseOrNaN(value: string): number {
  if (value.trim() === '') return Number.NaN;
  try {
    return rupeesToPaise(value);
  } catch {
    return Number.NaN;
  }
}

/**
 * Checks a product form with the API's schema. For an edit, an emptied code or unit becomes `null` so the API
 * clears it too.
 */
export function parseProductForm(
  values: ProductFormValues,
  mode: 'create' | 'update',
): Parsed<
  CreateProductInput | (Omit<CreateProductInput, 'code' | 'unit'> & { code: string | null; unit: string | null })
> {
  const parsed = createProductSchema.safeParse({
    ...values,
    unitPrice: paiseOrNaN(values.unitPrice),
    gstRate: Number(values.gstRate),
  });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  if (mode === 'create') return { ok: true, data: parsed.data };
  return { ok: true, data: { ...parsed.data, code: parsed.data.code ?? null, unit: parsed.data.unit ?? null } };
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

export function productToFormValues(product: Product): ProductFormValues {
  return {
    name: product.name,
    kind: product.kind,
    code: product.code ?? '',
    unit: product.unit ?? '',
    unitPrice: rupees(product.unitPrice),
    gstRate: String(product.gstRate),
  };
}

/** An invoice form row filled in from a product: one unit at its price and GST rate. */
export function productRow(product: Pick<Product, 'name' | 'unitPrice' | 'gstRate'>): ItemRow {
  return {
    description: product.name,
    quantity: '1',
    unitPrice: rupees(product.unitPrice),
    gstRate: String(product.gstRate),
    discount: '',
  };
}

/**
 * Adds a product to the invoice form's rows: it takes the place of a last row that is still blank, otherwise it
 * goes at the end.
 */
export function addProductRow(rows: ItemRow[], product: Pick<Product, 'name' | 'unitPrice' | 'gstRate'>): ItemRow[] {
  const last = rows.at(-1);
  const blank = last && !last.description.trim() && !last.unitPrice.trim() && !last.discount.trim();
  return [...(blank ? rows.slice(0, -1) : rows), productRow(product)];
}
