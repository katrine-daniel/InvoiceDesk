'use server';

import type { ReminderRunResult } from '@invoicedesk/shared';
import { redirect } from 'next/navigation';
import { queryString } from '../../lib/api';
import { callApi, withError } from '../../lib/server';

/** Sends today's due reminders now, then shows what happened. */
export async function runRemindersAction(): Promise<void> {
  const result = await callApi<ReminderRunResult>('/reminders', '/reminders/run', { method: 'POST' });
  if (!result.ok) redirect(withError('/reminders', result.message));
  const { sent, failed, skipped } = result.data;
  redirect(`/reminders${queryString({ sent, failed, skipped })}`);
}
