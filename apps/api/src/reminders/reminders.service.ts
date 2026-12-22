import {
  invoiceView,
  planReminders,
  reminderEmail,
  type ISODate,
  type ListRemindersQuery,
  type Page,
  type PlannedReminder,
  type ReminderRecord,
  type ReminderRunResult,
} from '@invoicedesk/shared';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CLOCK } from '../auth/auth.service';
import { MAILER, type Mailer } from './mailer';
import { REMINDER_STORE, type OpenInvoice, type ReminderStore } from './reminder-store';

type Clock = () => Date;

/**
 * Due and overdue reminders. `preview` shows what would go out today; `run` sends it. A reminder is claimed
 * in the database before the email is sent, so overlapping runs (two API instances, a manual run during the
 * scheduled one) never send the same reminder twice. Failed sends are retried by the next run.
 */
@Injectable()
export class RemindersService {
  private readonly logger = new Logger('Reminders');

  constructor(
    @Inject(REMINDER_STORE) private readonly store: ReminderStore,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async preview(businessId: string, today: ISODate): Promise<PlannedReminder[]> {
    return (await this.plan(businessId, today)).plan;
  }

  async run(businessId: string, today: ISODate): Promise<ReminderRunResult> {
    const business = await this.accounts.getBusiness(businessId);
    if (!business) throw new NotFoundException('Business not found');
    const { plan, open } = await this.plan(businessId, today);
    const byId = new Map(open.map((o) => [o.invoice.id, o.invoice]));
    const result: ReminderRunResult = { today, sent: 0, failed: 0, skipped: 0, reminders: [] };

    for (const planned of plan) {
      if (planned.skip || !planned.recipient) {
        result.skipped += 1;
        result.reminders.push({ ...planned, status: 'skipped' });
        continue;
      }
      const invoice = byId.get(planned.invoiceId)!;
      const view = invoiceView(invoice, today);
      const email = reminderEmail({
        businessName: business.name,
        customerName: invoice.customerName,
        invoiceNumber: invoice.number,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        total: view.totals.total,
        balanceDue: view.balanceDue,
        step: planned.step,
      });
      const id = await this.store.claim(businessId, {
        invoiceId: invoice.id,
        kind: planned.step.kind,
        offsetDays: planned.step.offsetDays,
        recipient: planned.recipient,
        subject: email.subject,
      });
      if (!id) {
        // Another run got there first.
        result.skipped += 1;
        result.reminders.push({ ...planned, skip: 'already_sent', status: 'skipped' });
        continue;
      }
      try {
        await this.mailer.send({ to: planned.recipient, ...email });
        await this.store.markSent(id, this.now());
        result.sent += 1;
        result.reminders.push({ ...planned, status: 'sent' });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.store.markFailed(id, message);
        this.logger.warn(`Reminder for ${invoice.number} to ${planned.recipient} failed: ${message}`);
        result.failed += 1;
        result.reminders.push({ ...planned, status: 'failed', error: message });
      }
    }
    return result;
  }

  /** The daily job: every business with sent invoices. One business failing does not stop the others. */
  async runAll(today: ISODate): Promise<{ businesses: number; sent: number; failed: number; skipped: number }> {
    const totals = { businesses: 0, sent: 0, failed: 0, skipped: 0 };
    for (const businessId of await this.store.businessesWithSentInvoices()) {
      try {
        const r = await this.run(businessId, today);
        totals.businesses += 1;
        totals.sent += r.sent;
        totals.failed += r.failed;
        totals.skipped += r.skipped;
      } catch (error) {
        this.logger.error(`Reminder run for business ${businessId} failed: ${String(error)}`);
      }
    }
    return totals;
  }

  list(businessId: string, query: ListRemindersQuery): Promise<Page<ReminderRecord>> {
    return this.store.list(businessId, query);
  }

  private async plan(businessId: string, today: ISODate): Promise<{ plan: PlannedReminder[]; open: OpenInvoice[] }> {
    const open = await this.store.openInvoices(businessId);
    const claimed = await this.store.claimedKeys(
      businessId,
      open.map((o) => o.invoice.id),
    );
    const plan = planReminders(
      open.map((o) => ({ invoice: invoiceView(o.invoice, today), customerEmail: o.customerEmail })),
      today,
      claimed,
    );
    return { plan, open };
  }
}
