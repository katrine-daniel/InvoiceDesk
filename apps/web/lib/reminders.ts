import type { PlannedReminder, ReminderSkipReason } from '@invoicedesk/shared';

/** What a finished run did, in one sentence for the notice on the reminders page. */
export function runSummary(query: { sent?: string; failed?: string; skipped?: string }): string | null {
  if (query.sent === undefined) return null;
  const count = (value: string | undefined) => (Number.isInteger(Number(value)) ? Number(value) : 0);
  const sent = count(query.sent);
  const failed = count(query.failed);
  const skipped = count(query.skipped);
  const parts = [`${sent} reminder${sent === 1 ? '' : 's'} sent`];
  if (failed > 0) parts.push(`${failed} failed (they will be tried again on the next run)`);
  if (skipped > 0) parts.push(`${skipped} skipped`);
  return `${parts.join(', ')}.`;
}

export const SKIP_LABELS: Record<ReminderSkipReason, string> = {
  already_sent: 'Already sent',
  no_email: 'Customer has no email address',
};

/** Splits the plan into reminders that will go out and ones that will not. */
export function splitPlan(plan: readonly PlannedReminder[]): { toSend: PlannedReminder[]; skipped: PlannedReminder[] } {
  return { toSend: plan.filter((p) => !p.skip), skipped: plan.filter((p) => p.skip) };
}
