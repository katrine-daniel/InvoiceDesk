import {
  describeReminderStep,
  formatINR,
  type Page,
  type PlannedReminder,
  type ReminderRecord,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { RemindersTable } from '../../components/Payments';
import { primaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { queryString } from '../../lib/api';
import { runSummary, SKIP_LABELS, splitPlan } from '../../lib/reminders';
import { apiUrl, callApi } from '../../lib/server';
import { runRemindersAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function RemindersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; error?: string; sent?: string; failed?: string; skipped?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Reminders" active="reminders" />;
  const query = await searchParams;
  const qs = queryString({ page: query.page });
  const [preview, history] = await Promise.all([
    callApi<PlannedReminder[]>(`/reminders${qs}`, '/reminders/preview'),
    callApi<Page<ReminderRecord>>(`/reminders${qs}`, `/reminders${qs}`),
  ]);
  const summary = runSummary(query);
  const plan = preview.ok ? splitPlan(preview.data) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader title="Payment reminders" active="reminders" demo={false} />
      {query.error && <Notice tone="red">{query.error}</Notice>}
      {summary && <Notice tone="green">{summary}</Notice>}

      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Customers with an email address get a reminder 3 days before the due date, on the due date, and 1, 7, 15 and 30
        days after it, then every 30 days until the invoice is paid. Each reminder is sent only once. The daily run
        sends them automatically when it is switched on; you can also send today&rsquo;s now.
      </p>

      <section aria-labelledby="today-heading" className="mb-10">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 id="today-heading" className="text-lg font-semibold">
            Due today
          </h2>
          {plan && plan.toSend.length > 0 && (
            <form action={runRemindersAction}>
              <button type="submit" className={primaryButton}>
                Send {plan.toSend.length} reminder{plan.toSend.length === 1 ? '' : 's'} now
              </button>
            </form>
          )}
        </div>
        {!preview.ok && <Notice tone="red">{preview.message}</Notice>}
        {plan && plan.toSend.length + plan.skipped.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
            No invoice needs a reminder today.
          </p>
        )}
        {plan && plan.toSend.length + plan.skipped.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
            {[...plan.toSend, ...plan.skipped].map((p) => (
              <li key={p.invoiceId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span>
                  <Link href={`/invoices/${p.invoiceId}`} className="font-medium text-indigo-700 hover:underline">
                    {p.invoiceNumber}
                  </Link>{' '}
                  · {p.customerName} · {formatINR(p.balanceDue)} due
                  <span className="block text-xs text-slate-500">
                    {describeReminderStep(p.step)}
                    {p.recipient ? ` · ${p.recipient}` : ''}
                  </span>
                </span>
                <span className={p.skip ? 'text-xs text-slate-500' : 'text-xs font-medium text-emerald-700'}>
                  {p.skip ? SKIP_LABELS[p.skip] : 'Will be sent'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="mb-3 text-lg font-semibold">
          Sent reminders
        </h2>
        {!history.ok && <Notice tone="red">{history.message}</Notice>}
        {history.ok && (
          <>
            <RemindersTable reminders={history.data.data} showInvoice />
            <Pagination
              page={history.data.page}
              totalPages={history.data.totalPages}
              total={history.data.total}
              href={(page) => `/reminders${queryString({ page })}`}
            />
          </>
        )}
      </section>
    </main>
  );
}
