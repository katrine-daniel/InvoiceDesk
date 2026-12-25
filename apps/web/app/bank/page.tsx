import { formatINR, type BankTransactionRecord, type UnmatchedBankLine } from '@invoicedesk/shared';
import Link from 'next/link';
import { inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../components/ui';
import { importMessage, matchedLines } from '../../lib/bank';
import { formatDate } from '../../lib/format';
import { apiUrl, callApi } from '../../lib/server';
import { confirmMatchAction, importStatementAction, undoMatchAction } from './actions';

export const dynamic = 'force-dynamic';

function Line({ line }: { line: BankTransactionRecord }) {
  return (
    <div className="min-w-0">
      <p className="font-medium tabular-nums">
        {formatINR(line.amount)} <span className="font-normal text-slate-500">· {formatDate(line.date)}</span>
      </p>
      <p className="truncate text-sm text-slate-600">
        {line.description}
        {line.reference && <span className="text-slate-400"> · {line.reference}</span>}
      </p>
    </div>
  );
}

function Unmatched({ line }: { line: UnmatchedBankLine }) {
  return (
    <li className="space-y-3 p-4">
      <Line line={line} />
      {line.suggestions.length === 0 ? (
        <p className="text-sm text-slate-500">
          No open invoice fits this amount. If it pays an invoice, record the payment on that invoice.
        </p>
      ) : (
        <ul className="space-y-2">
          {line.suggestions.map((s) => (
            <li
              key={s.invoiceId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3"
            >
              <div className="text-sm">
                <Link href={`/invoices/${s.invoiceId}`} className="font-medium text-indigo-700 hover:underline">
                  {s.invoiceNumber}
                </Link>{' '}
                · {s.customerName} · balance {formatINR(s.balanceDue)}
                <p className="text-xs text-slate-500">{s.reasons.join(' · ')}</p>
              </div>
              <form action={confirmMatchAction}>
                <input type="hidden" name="transactionId" value={line.id} />
                <input type="hidden" name="invoiceId" value={s.invoiceId} />
                <button type="submit" className={primaryButton}>
                  Confirm match
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!apiUrl()) return <NeedsApi title="Bank" active="bank" />;
  const params = await searchParams;
  const [unmatched, all] = await Promise.all([
    callApi<UnmatchedBankLine[]>('/bank', '/bank/transactions/unmatched'),
    callApi<BankTransactionRecord[]>('/bank', '/bank/transactions'),
  ]);
  const imported = importMessage(params);
  const error = typeof params.error === 'string' ? params.error : null;
  const matched = typeof params.matched === 'string' ? params.matched : null;
  const recent = all.ok ? matchedLines(all.data) : [];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader title="Bank" active="bank" demo={false} />

      <form
        action={importStatementAction}
        className="mb-6 flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      >
        <label className="text-sm">
          <span className="font-medium">Bank statement (CSV)</span>
          <input type="file" name="file" accept=".csv,text/csv" required className={inputClass} />
        </label>
        <button type="submit" className={primaryButton}>
          Upload statement
        </button>
        <p className="w-full text-xs text-slate-500">
          Lines imported before are skipped, so overlapping statements are safe to upload.
        </p>
      </form>

      {error && <Notice tone="red">{error}</Notice>}
      {imported && <Notice tone="green">{imported}</Notice>}
      {matched && <Notice tone="green">Payment recorded on {matched}.</Notice>}

      <section className="mb-8">
        <h2 className="mb-1 text-lg font-semibold">Money received to match</h2>
        <p className="mb-3 text-sm text-slate-600">
          Suggestions are only hints: an invoice is marked paid only when you confirm a match.
        </p>
        {!unmatched.ok && <Notice tone="red">{unmatched.message}</Notice>}
        {unmatched.ok && unmatched.data.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            Nothing to match. Upload a statement to see new money received.
          </p>
        )}
        {unmatched.ok && unmatched.data.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
            {unmatched.data.map((line) => (
              <Unmatched key={line.id} line={line} />
            ))}
          </ul>
        )}
      </section>

      {recent.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Recently matched</h2>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
            {recent.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <Line line={line} />
                <div className="flex items-center gap-3 text-sm">
                  {line.match && (
                    <Link href={`/invoices/${line.match.invoiceId}`} className="text-indigo-700 hover:underline">
                      {line.match.invoiceNumber}
                    </Link>
                  )}
                  <form action={undoMatchAction}>
                    <input type="hidden" name="transactionId" value={line.id} />
                    <button type="submit" className={secondaryButton}>
                      Undo
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
