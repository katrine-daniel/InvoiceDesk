import { todayIn, type ISODate } from '@invoicedesk/shared';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CLOCK } from '../auth/auth.service';
import { RecurringService } from '../recurring/recurring.service';
import { RemindersService } from './reminders.service';

/** When the daily jobs run, read from the environment once at start-up. */
export interface SchedulerConfig {
  enabled: boolean;
  /** Hour of the day in India (0–23) from which the day's jobs run. */
  hour: number;
  /** How often to check whether the day's jobs are due, in milliseconds. */
  checkEveryMs: number;
}

export const SCHEDULER_CONFIG = Symbol('SCHEDULER_CONFIG');

/** REMINDERS_ENABLED=true turns the daily jobs on; REMINDER_HOUR (default 9) is the hour in India they start. */
export function loadSchedulerConfig(env: NodeJS.ProcessEnv = process.env): SchedulerConfig {
  if (env.REMINDERS_ENABLED && !['true', 'false'].includes(env.REMINDERS_ENABLED))
    throw new Error('REMINDERS_ENABLED must be true or false.');
  const hour = env.REMINDER_HOUR ? Number(env.REMINDER_HOUR) : 9;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23)
    throw new Error('REMINDER_HOUR must be a whole number from 0 to 23.');
  return { enabled: env.REMINDERS_ENABLED === 'true', hour, checkEveryMs: 10 * 60 * 1000 };
}

/** The hour of `now` in India. */
export function hourIn(timeZone: string, now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
}

type Clock = () => Date;

/**
 * Runs the daily jobs once a day after the configured hour: the drafts recurring invoices owe, payment
 * reminders for every business, and removal of expired refresh tokens. A restart may run them again the same
 * day; the unique indexes on reminders and on recurring invoice dates make that harmless.
 */
@Injectable()
export class DailyJobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('DailyJobs');
  private timer: NodeJS.Timeout | undefined;
  private lastRun: ISODate | undefined;
  private running: Promise<void> | undefined;

  constructor(
    @Inject(SCHEDULER_CONFIG) private readonly config: SchedulerConfig,
    @Inject(RemindersService) private readonly reminders: RemindersService,
    @Inject(RecurringService) private readonly recurring: RecurringService,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.enabled) return;
    this.logger.log(`Daily jobs on: recurring invoices and reminders from ${this.config.hour}:00 India time`);
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.config.checkEveryMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Runs the jobs if today's run is due and none is in progress. Returns whether it ran. */
  async tick(): Promise<boolean> {
    const now = this.now();
    const today = todayIn('Asia/Kolkata', now);
    if (this.running || this.lastRun === today || hourIn('Asia/Kolkata', now) < this.config.hour) return false;
    this.running = this.runJobs(today, now);
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
    return true;
  }

  private async runJobs(today: ISODate, now: Date): Promise<void> {
    try {
      const drafts = await this.recurring.runAll(today);
      this.logger.log(
        `Recurring invoices for ${today}: ${drafts.invoices} drafts from ${drafts.schedules} schedules, ` +
          `${drafts.failed} failed`,
      );
      const r = await this.reminders.runAll(today);
      this.logger.log(
        `Reminders for ${today}: ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped (${r.businesses} businesses)`,
      );
      const removed = await this.accounts.deleteExpiredRefreshTokens(now);
      this.logger.log(`Removed ${removed} expired refresh tokens`);
      this.lastRun = today;
    } catch (error) {
      // lastRun stays unset, so the next check tries again.
      this.logger.error(`Daily jobs failed: ${String(error)}`);
    }
  }
}
