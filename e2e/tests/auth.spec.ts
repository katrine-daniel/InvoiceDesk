import { expect, test } from '@playwright/test';
import { newUser, register, signIn } from './helpers';

test('a new business registers, signs out and signs in again @mobile', async ({ page }) => {
  const user = newUser();
  await register(page, user);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, user);
  await expect(page.getByRole('heading', { level: 1, name: 'Invoices' })).toBeVisible();
});

test('a signed-out visitor is sent to sign in and then back to the page they asked for', async ({ page }) => {
  const user = newUser();
  await register(page, user);
  await page.context().clearCookies();

  await page.goto('/customers');
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
});

test('a wrong password is refused with a message', async ({ page }) => {
  const user = newUser();
  await register(page, user);
  await page.context().clearCookies();

  await signIn(page, { ...user, password: 'wrong-password-1' });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
