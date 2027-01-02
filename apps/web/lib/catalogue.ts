import type { Page, Product } from '@invoicedesk/shared';
import { callApi } from './server';

/** The catalogue for the invoice form's picker (the first 200 by name); empty when it cannot be loaded. */
export async function catalogue(here: string): Promise<Product[]> {
  const result = await callApi<Page<Product>>(here, '/products?pageSize=200');
  return result.ok ? result.data.data : [];
}
