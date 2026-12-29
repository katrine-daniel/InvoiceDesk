import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export interface TestUser {
  businessName: string;
  name: string;
  email: string;
  password: string;
}

/** A fresh user for each test, so tests never share data and can run against any database. */
export function newUser(): TestUser {
  const id = randomBytes(6).toString('hex');
  return {
    businessName: `E2E Prints ${id}`,
    name: 'E2E Owner',
    email: `e2e-${id}@example.test`,
    password: `e2e-${randomBytes(9).toString('hex')}1`,
  };
}

export async function register(page: Page, user: TestUser): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Business name').fill(user.businessName);
  await page.getByLabel('State code').fill('27');
  await page.getByLabel('Your name').fill(user.name);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Invoices' })).toBeVisible();
}

export async function signIn(page: Page, user: TestUser, path = '/login'): Promise<void> {
  await page.goto(path);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
