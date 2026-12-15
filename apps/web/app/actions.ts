'use server';

import { fieldErrors, loginSchema, registerSchema, type AuthTokens } from '@invoicedesk/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ACCESS_COOKIE,
  formFields,
  login,
  logout,
  REFRESH_COOKIE,
  register,
  safeNextPath,
  sessionCookies,
} from '../lib/session';

export interface FormState {
  message?: string;
  errors?: Record<string, string>;
  /** What the user typed (never the password), so the form keeps it after an error. */
  values?: Record<string, string>;
}

const NO_API = 'Signing in needs the InvoiceDesk API. Start it and set INVOICEDESK_API_URL for the web app.';
const REGISTER_FIELDS = ['businessName', 'stateCode', 'gstin', 'name', 'email', 'password'] as const;

async function storeSession(tokens: AuthTokens): Promise<void> {
  const jar = await cookies();
  for (const cookie of sessionCookies(tokens)) jar.set(cookie.name, cookie.value, cookie.options);
}

function withoutPassword(values: Record<string, string>): Record<string, string> {
  const rest = { ...values };
  delete rest.password;
  return rest;
}

export async function loginAction(_previous: FormState, form: FormData): Promise<FormState> {
  const apiUrl = process.env.INVOICEDESK_API_URL;
  if (!apiUrl) return { message: NO_API };
  const fields = formFields(form, ['email', 'password']);
  const parsed = loginSchema.safeParse(fields);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: withoutPassword(fields) };

  const result = await login(apiUrl, parsed.data);
  if (!result.ok) return { message: result.message, errors: result.errors, values: withoutPassword(fields) };
  await storeSession(result.data.tokens);
  redirect(safeNextPath(form.get('next')?.toString()));
}

export async function registerAction(_previous: FormState, form: FormData): Promise<FormState> {
  const apiUrl = process.env.INVOICEDESK_API_URL;
  if (!apiUrl) return { message: NO_API };
  const fields = formFields(form, REGISTER_FIELDS);
  // The same rules the API applies, checked here first so mistakes show without a round trip.
  const parsed = registerSchema.safeParse(fields);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values: withoutPassword(fields) };

  const result = await register(apiUrl, parsed.data);
  if (!result.ok) return { message: result.message, errors: result.errors, values: withoutPassword(fields) };
  await storeSession(result.data.tokens);
  redirect('/');
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const apiUrl = process.env.INVOICEDESK_API_URL;
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  // Revoke the session on the API too; the cookies go either way.
  if (apiUrl && refreshToken) await logout(apiUrl, refreshToken);
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect('/login');
}
