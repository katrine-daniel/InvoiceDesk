import { invoiceDetails, Prisma, toCoreInvoice, type PrismaClient } from '@invoicedesk/db';
import {
  pageOf,
  reminderKey,
  type Invoice,
  type ListRemindersQuery,
  type Page,
  type ReminderKind,
  type ReminderRecord,
} from '@invoicedesk/shared';

/** A sent invoice that may need a reminder, with its customer's email address. */
export interface OpenInvoice {
  invoice: Invoice;
  customerEmail: string | null;
}

export interface NewReminder {
  invoiceId: string;
  kind: ReminderKind;
  offsetDays: number;
  recipient: string;
  subject: string;
}

/**
 * Reminder emails of one business. The store is what guarantees that a reminder is sent once: `claim`
 * succeeds for only one caller per invoice and schedule step, however many runs overlap.
 */
export interface ReminderStore {
  /** Ids of businesses with at least one sent invoice: the ones the daily job looks at. */
  businessesWithSentInvoices(): Promise<string[]>;
  /** The business's sent invoices with their payments and customer email. */
  openInvoices(businessId: string): Promise<OpenInvoice[]>;
  /** `reminderKey`s of reminders already sent or being sent for these invoices (failed ones are left out). */
  claimedKeys(businessId: string, invoiceIds: string[]): Promise<Set<string>>;
  /**
   * Takes the reminder for sending: inserts it as pending, or takes over a failed attempt. Returns its id,
   * or null when it is already sent or being sent by someone else.
   */
  claim(businessId: string, reminder: NewReminder): Promise<string | null>;
  markSent(id: string, at: Date): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  list(businessId: string, query: ListRemindersQuery): Promise<Page<ReminderRecord>>;
}

export const REMINDER_STORE = Symbol('REMINDER_STORE');

const UNIQUE_VIOLATION = 'P2002';

/** Reminders in PostgreSQL; the unique index on (invoice, kind, offset) backs up `claim`. */
export class PrismaReminderStore implements ReminderStore {
  constructor(private readonly prisma: PrismaClient) {}

  async businessesWithSentInvoices(): Promise<string[]> {
    const rows = await this.prisma.invoice.findMany({
      where: { state: 'sent' },
      distinct: ['businessId'],
      select: { businessId: true },
    });
    return rows.map((r) => r.businessId);
  }

  async openInvoices(businessId: string): Promise<OpenInvoice[]> {
    const rows = await this.prisma.invoice.findMany({
      where: { businessId, state: 'sent' },
      include: { ...invoiceDetails, customer: { select: { name: true, email: true } } },
    });
    return rows.map((row) => ({ invoice: toCoreInvoice(row), customerEmail: row.customer.email }));
  }

  async claimedKeys(businessId: string, invoiceIds: string[]): Promise<Set<string>> {
    if (invoiceIds.length === 0) return new Set();
    const rows = await this.prisma.reminder.findMany({
      where: { businessId, invoiceId: { in: invoiceIds }, status: { in: ['pending', 'sent'] } },
      select: { invoiceId: true, kind: true, offsetDays: true },
    });
    return new Set(rows.map((r) => reminderKey(r.invoiceId, r)));
  }

  async claim(businessId: string, reminder: NewReminder): Promise<string | null> {
    try {
      const created = await this.prisma.reminder.create({
        data: { businessId, ...reminder, status: 'pending' },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== UNIQUE_VIOLATION) throw error;
    }
    // Already there: retry it only if the last attempt failed, and only if nobody else took it meanwhile.
    const where = {
      invoiceId_kind_offsetDays: {
        invoiceId: reminder.invoiceId,
        kind: reminder.kind,
        offsetDays: reminder.offsetDays,
      },
    };
    const existing = await this.prisma.reminder.findUnique({ where, select: { id: true } });
    if (!existing) return null;
    const { count } = await this.prisma.reminder.updateMany({
      where: { id: existing.id, businessId, status: 'failed' },
      data: {
        status: 'pending',
        recipient: reminder.recipient,
        subject: reminder.subject,
        error: null,
        attempts: { increment: 1 },
      },
    });
    return count > 0 ? existing.id : null;
  }

  async markSent(id: string, at: Date): Promise<void> {
    await this.prisma.reminder.update({ where: { id }, data: { status: 'sent', sentAt: at, error: null } });
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.prisma.reminder.update({ where: { id }, data: { status: 'failed', error: error.slice(0, 500) } });
  }

  async list(businessId: string, query: ListRemindersQuery): Promise<Page<ReminderRecord>> {
    const where: Prisma.ReminderWhereInput = {
      businessId,
      ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.reminder.count({ where }),
      this.prisma.reminder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { invoice: { select: { number: true, customer: { select: { name: true } } } } },
      }),
    ]);
    return pageOf(
      rows.map((r) => ({
        id: r.id,
        invoiceId: r.invoiceId,
        invoiceNumber: r.invoice.number,
        customerName: r.invoice.customer.name,
        recipient: r.recipient,
        kind: r.kind,
        offsetDays: r.offsetDays,
        status: r.status,
        subject: r.subject,
        error: r.error,
        createdAt: r.createdAt.toISOString(),
        sentAt: r.sentAt?.toISOString() ?? null,
      })),
      total,
      query.page,
      query.pageSize,
    );
  }
}
