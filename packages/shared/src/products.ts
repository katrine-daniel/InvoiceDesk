import { z } from 'zod';
import { MAX_UNIT_PRICE } from './invoicing';
import { GST_RATES, type GstRate, type InvoiceItem, type Paise } from './types';

/**
 * The product and service catalogue: what a business sells, with its HSN code (goods) or SAC (services), a
 * default price before GST and a default GST rate, so invoice items can be picked instead of typed.
 */

export const PRODUCT_KINDS = ['goods', 'service'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = { goods: 'Goods', service: 'Service' };

/** The name of the code each kind carries. */
export const PRODUCT_CODE_LABELS: Record<ProductKind, string> = { goods: 'HSN code', service: 'SAC' };

/**
 * Why a code does not fit the kind, or null when it does. HSN codes for goods have 4, 6 or 8 digits; service
 * accounting codes (SAC) have 6 digits and start with 99, which no HSN code does.
 */
export function productCodeProblem(kind: ProductKind, code: string): string | null {
  if (!/^\d+$/.test(code)) return 'Use digits only';
  if (kind === 'service') {
    return /^99\d{4}$/.test(code) ? null : 'A SAC has 6 digits and starts with 99';
  }
  if (![4, 6, 8].includes(code.length)) return 'An HSN code has 4, 6 or 8 digits';
  if (code.startsWith('99')) return 'Codes starting with 99 are SACs; choose Service';
  return null;
}

/** A catalogue entry. */
export interface Product {
  id: string;
  name: string;
  kind: ProductKind;
  /** HSN code for goods, SAC for services; null when not recorded. */
  code: string | null;
  /** How it is counted on an invoice ("pcs", "kg", "hour"); null when not recorded. */
  unit: string | null;
  /** Default price of one unit before GST, in paise. */
  unitPrice: Paise;
  gstRate: GstRate;
}

/** An invoice item filled in from a product: one unit at its price and GST rate, without a discount. */
export function productItem(product: Pick<Product, 'name' | 'unitPrice' | 'gstRate'>): Required<InvoiceItem> {
  return {
    description: product.name,
    quantity: 1,
    unitPrice: product.unitPrice,
    gstRate: product.gstRate,
    discount: 0,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Requests

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const productFields = {
  name: z.string().trim().min(1, 'Enter the name').max(200),
  kind: z.enum(PRODUCT_KINDS, { message: 'Choose goods or service' }),
  code: z.preprocess(emptyToUndefined, z.string().trim().max(8, 'Use at most 8 digits').nullable().optional()),
  unit: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  unitPrice: z
    .number({ message: 'Enter a price' })
    .int('Prices are whole paise')
    .min(0, 'Price cannot be negative')
    .max(MAX_UNIT_PRICE),
  gstRate: z
    .number({ message: 'Choose a GST rate' })
    .refine((r) => (GST_RATES as readonly number[]).includes(r), { message: 'Choose 0, 5, 12, 18 or 28%' }),
};

const codeFitsKind = (v: { kind?: ProductKind; code?: string | null }) =>
  !v.kind || !v.code || productCodeProblem(v.kind, v.code) === null;
const codeIssue = (v: { kind?: ProductKind; code?: string | null }, ctx: z.RefinementCtx) => {
  if (v.kind && v.code && !codeFitsKind(v))
    ctx.addIssue({ code: 'custom', message: productCodeProblem(v.kind, v.code)!, path: ['code'] });
};

/** POST /products. */
export const createProductSchema = z.object(productFields).strict().superRefine(codeIssue);
export type CreateProductInput = z.infer<typeof createProductSchema>;

/** PATCH /products/:id: any of the fields; `null` clears the code or unit. */
export const updateProductSchema = z
  .object(productFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .superRefine(codeIssue);
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

/** GET /products: search by name or code, kind, and pages (up to 200 for the invoice form's picker). */
export const listProductsQuerySchema = z.object({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  kind: z.preprocess(emptyToUndefined, z.enum(PRODUCT_KINDS).optional()),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(200).default(20)),
});
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
