import { formatINR, type InvoiceView } from '@invoicedesk/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { logoutAction } from '../app/actions';
import { formatDate } from '../lib/format';
import { StatusBadge } from './StatusBadge';
import { secondaryButton } from './styles';

export type NavKey =
  | 'dashboard'
  | 'invoices'
  | 'quotations'
  | 'recurring'
  | 'customers'
  | 'products'
  | 'bills'
  | 'expenses'
  | 'reminders'
  | 'reports'
  | 'bank';

/** Page header with the navigation, the demo badge or the sign-out button. */
export function AppHeader({
  title,
  active,
  demo,
  actions,
}: {
  title: string;
  active: NavKey;
  demo: boolean;
  actions?: ReactNode;
}) {
  const nav = (href: string, label: string, key: typeof active) => (
    <Link
      href={href}
      aria-current={active === key ? 'page' : undefined}
      className={`rounded-md px-3 py-1 text-sm font-medium ${
        active === key ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
      }`}
    >
      {label}
    </Link>
  );
  return (
    <header className="mb-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Main" className="flex flex-wrap items-center gap-2">
          <span className="mr-2 text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</span>
          {nav('/dashboard', 'Dashboard', 'dashboard')}
          {nav('/', 'Invoices', 'invoices')}
          {nav('/quotations', 'Quotations', 'quotations')}
          {nav('/recurring', 'Recurring', 'recurring')}
          {nav('/customers', 'Customers', 'customers')}
          {nav('/products', 'Products', 'products')}
          {nav('/bills', 'Bills', 'bills')}
          {nav('/expenses', 'Expenses', 'expenses')}
          {nav('/reminders', 'Reminders', 'reminders')}
          {nav('/reports', 'GST report', 'reports')}
          {nav('/bank', 'Bank', 'bank')}
        </nav>
        {demo ? (
          <span className="rounded-md bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
            Demo data · fictional business
          </span>
        ) : (
          <form action={logoutAction}>
            <button type="submit" className={secondaryButton}>
              Sign out
            </button>
          </form>
        )}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: ReactNode }) {
  const style =
    tone === 'red'
      ? 'border-red-200 bg-red-50 text-red-800'
      : tone === 'green'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
        : 'border-amber-200 bg-amber-50 text-amber-900';
  return (
    <p role={tone === 'red' ? 'alert' : undefined} className={`mb-6 rounded-md border px-4 py-3 text-sm ${style}`}>
      {children}
    </p>
  );
}

/** "Previous / Page 2 of 5 / Next" with links built by `href`. */
export function Pagination({
  page,
  totalPages,
  total,
  href,
}: {
  page: number;
  totalPages: number;
  total: number;
  href: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  const link = (target: number, label: string, enabled: boolean) =>
    enabled ? (
      <Link href={href(target)} className={secondaryButton} rel={label === 'Next' ? 'next' : 'prev'}>
        {label}
      </Link>
    ) : (
      <span className={`${secondaryButton} cursor-not-allowed opacity-50`} aria-disabled="true">
        {label}
      </span>
    );
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-2 text-sm text-slate-600">
      {link(page - 1, 'Previous', page > 1)}
      <span>
        Page {page} of {totalPages} · {total} in all
      </span>
      {link(page + 1, 'Next', page < totalPages)}
    </nav>
  );
}

/** The invoice list. Rows link to the invoice page when `linked` (not for demo data). */
export function InvoiceTable({
  invoices,
  linked,
  empty,
}: {
  invoices: InvoiceView[];
  linked: boolean;
  empty: ReactNode;
}) {
  const head = ['Invoice', 'Customer', 'Issued', 'Due', 'Total', 'Balance', 'Status'];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className={`px-4 py-3 ${h === 'Total' || h === 'Balance' ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {invoices.map((inv) => (
            <tr key={inv.id} className="hover:bg-slate-50">
              <td className="whitespace-nowrap px-4 py-3 font-medium">
                {linked ? (
                  <Link href={`/invoices/${inv.id}`} className="text-indigo-700 hover:underline">
                    {inv.number}
                  </Link>
                ) : (
                  inv.number
                )}
              </td>
              <td className="px-4 py-3">{inv.customerName}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(inv.issueDate)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(inv.dueDate)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatINR(inv.totals.total)}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                {inv.balanceDue > 0 ? formatINR(inv.balanceDue) : '—'}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={inv.status} daysOverdue={inv.daysOverdue} />
              </td>
            </tr>
          ))}
          {invoices.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-4 py-10 text-center text-slate-500">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="mt-1 text-xs text-red-700">
      {message}
    </p>
  ) : null;
}

/** Shown on pages that change data when the web app runs on demo data only. */
export function NeedsApi({ title, active = 'invoices' }: { title: string; active?: NavKey }) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader title={title} active={active} demo />
      <Notice>
        Creating and editing needs the InvoiceDesk API. Start it and set INVOICEDESK_API_URL for the web app.{' '}
        <Link href="/" className="font-medium underline">
          Back to the demo invoices
        </Link>
      </Notice>
    </main>
  );
}
