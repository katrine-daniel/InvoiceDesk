import { todayIn } from '@invoicedesk/shared';
import { ExpenseForm } from '../../../components/ExpenseForm';
import { AppHeader, NeedsApi } from '../../../components/ui';
import { emptyExpense } from '../../../lib/expenses';
import { apiUrl } from '../../../lib/server';

export const dynamic = 'force-dynamic';

export default function NewExpensePage() {
  if (!apiUrl()) return <NeedsApi title="Record expense" active="expenses" />;
  const today = todayIn();
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title="Record expense" active="expenses" demo={false} />
      <ExpenseForm initial={emptyExpense(today)} today={today} />
    </main>
  );
}
