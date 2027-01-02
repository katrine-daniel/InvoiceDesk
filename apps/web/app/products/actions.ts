'use server';

import type { Product } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { parseProductForm, productFormValues, type ProductFormValues } from '../../lib/products';
import { callApi, withError } from '../../lib/server';

export interface ProductFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: ProductFormValues;
}

/** Adds a product, or saves changes when the form carries an `id`. */
export async function saveProductAction(_previous: ProductFormState, form: FormData): Promise<ProductFormState> {
  const id = form.get('id')?.toString();
  const values = productFormValues(form);
  const parsed = parseProductForm(values, id ? 'update' : 'create');
  if (!parsed.ok) return { errors: parsed.errors, values, message: 'Check the highlighted fields.' };

  const here = id ? `/products/${id}/edit` : '/products/new';
  const result = id
    ? await callApi<Product>(here, `/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: parsed.data })
    : await callApi<Product>(here, '/products', { method: 'POST', body: parsed.data });
  if (!result.ok) return { message: result.message, errors: result.errors, values };
  redirect('/products');
}

export async function deleteProductAction(form: FormData): Promise<void> {
  const id = form.get('id')?.toString() ?? '';
  const result = await callApi('/products', `/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  redirect(result.ok ? '/products' : withError('/products', result.message));
}
