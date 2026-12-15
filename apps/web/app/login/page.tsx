import type { Metadata } from 'next';
import { LoginForm } from '../../components/AuthForms';
import { safeNextPath } from '../../lib/session';

export const metadata: Metadata = { title: 'Sign in · InvoiceDesk' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNextPath(next)} />;
}
