import { expect, test } from '@playwright/test';
import { newUser, register } from './helpers';

test('create a customer and an invoice, send it, record the payment and see it in the reports', async ({ page }) => {
  await register(page, newUser());

  // New invoice, adding the customer on the way. A new business has no customers yet,
  // so the page offers "Add customer" in place of the form.
  await page.goto('/invoices/new');
  await page.getByRole('link', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Sharma Traders');
  await page.getByLabel('State code').fill('27');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await expect(page).toHaveURL(/\/invoices\/new\?customerId=/);
  await expect(page.getByLabel('Customer')).toHaveValue(/.+/);

  // 2 × ₹1,000 at 18% GST within the same state: CGST + SGST, total ₹2,360.
  await page.getByLabel('Description').fill('Vinyl banners');
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Unit price (₹)').fill('1000');
  await page.getByLabel('GST', { exact: true }).selectOption('18');
  await expect(page.getByText('Same state as your business: CGST + SGST.')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();

  await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1, name: /^Invoice / })).toBeVisible();
  await expect(page.getByText('2,360').first()).toBeVisible();

  await page.getByRole('button', { name: 'Mark as sent' }).click();
  await expect(page.getByRole('button', { name: 'Mark as sent' })).toHaveCount(0);

  // The payment form offers the full balance due.
  const paymentForm = page.locator('form').filter({ hasText: 'Record a payment' });
  await expect(paymentForm.locator('input[name="amount"]')).toHaveValue(/^2,?360(\.00)?$/);
  await paymentForm.locator('input[name="reference"]').fill('UTR-E2E-1');
  await paymentForm.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('Payment recorded.')).toBeVisible();
  await expect(page.getByText('UTR-E2E-1')).toBeVisible();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();

  // The invoice list, dashboard and GST report all include it.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Invoices' }).click();
  await expect(page.getByText('Sharma Traders').first()).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('2,360');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'GST report' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'GST report' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download Excel' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
});
