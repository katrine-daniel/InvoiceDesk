import { todayIn, type Expense } from '@invoicedesk/shared';
import { notFound } from 'next/navigation';
import { ExpenseForm } from '../../../../components/ExpenseForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { expenseToFormValues } from '../../../../lib/expenses';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit expense" active="expenses" />;
  const { id } = await params;
  const result = await callApi<Expense>(`/expenses/${id}/edit`, `/expenses/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title="Edit expense" active="expenses" demo={false} />
      {result.ok ? (
        <ExpenseForm id={id} initial={expenseToFormValues(result.data)} today={todayIn()} />
      ) : (
        <Notice tone="red">{result.message}</Notice>
      )}
    </main>
  );
}
