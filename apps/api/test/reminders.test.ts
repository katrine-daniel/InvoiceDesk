import { todayIn } from '@invoicedesk/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadMailConfig } from '../src/reminders/mailer';
import { RemindersService } from '../src/reminders/reminders.service';
import { RecurringService } from '../src/recurring/recurring.service';
import { DailyJobs, hourIn, loadSchedulerConfig } from '../src/reminders/scheduler';
import { createTestApp, registerBusiness, testConfig, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

function day(n: number, from = todayIn()): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const items = [{ description: 'Kurta stitching', quantity: 1, unitPrice: 100_000, gstRate: 5 }];

/** A sent invoice for a new customer, due `dueIn` days from today. */
async function sentInvoice(name: string, email: string | undefined, dueIn: number, auth = owner): Promise<string> {
  const customer = await t
    .http()
    .post('/api/customers')
    .set(auth)
    .send({ name, stateCode: '27', ...(email ? { email } : {}) })
    .expect(201);
  const invoice = await t
    .http()
    .post('/api/invoices')
    .set(auth)
    .send({ customerId: customer.body.id, issueDate: day(Math.min(dueIn, 0) - 30), dueDate: day(dueIn), items })
    .expect(201);
  await t.http().post(`/api/invoices/${invoice.body.id}/send`).set(auth).expect(200);
  return invoice.body.id;
}

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
});

afterEach(async () => {
  await t.app.close();
});

describe('reminder runs', () => {
  it('sends due and overdue reminders once and skips customers without email', async () => {
    const overdue = await sentInvoice('Patil Boutique', 'accounts@patil.example', -7);
    await sentInvoice('Shah Fabrics', 'shah@example.com', 2);
    await sentInvoice('No Email Traders', undefined, 0);
    await sentInvoice('Later Ltd', 'later@example.com', 20);

    const preview = await t.http().get('/api/reminders/preview').set(owner).expect(200);
    expect(preview.body.map((p: { customerName: string; skip: string | null }) => [p.customerName, p.skip])).toEqual([
      ['Patil Boutique', null],
      ['Shah Fabrics', null],
      ['No Email Traders', 'no_email'],
    ]);

    const run = await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect(run.body).toMatchObject({ today: todayIn(), sent: 2, failed: 0, skipped: 1 });
    expect(t.mailer.sent.map((m) => m.to).sort()).toEqual(['accounts@patil.example', 'shah@example.com']);
    const patil = t.mailer.sent.find((m) => m.to === 'accounts@patil.example')!;
    expect(patil.subject).toMatch(/^Overdue: invoice INV-0001 \(₹1,050\.00, due /);
    expect(patil.text).toContain('Asha Tailors (demo)');

    // Running again the same day sends nothing new.
    const again = await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect(again.body).toMatchObject({ sent: 0, skipped: 3 });
    expect(t.mailer.sent).toHaveLength(2);

    const history = await t.http().get('/api/reminders').set(owner).expect(200);
    expect(history.body.total).toBe(2);
    const forInvoice = await t.http().get(`/api/reminders?invoiceId=${overdue}`).set(owner).expect(200);
    expect(forInvoice.body.data).toEqual([
      expect.objectContaining({
        invoiceNumber: 'INV-0001',
        customerName: 'Patil Boutique',
        kind: 'overdue',
        offsetDays: 7,
        status: 'sent',
      }),
    ]);
  });

  it('stops reminding once the invoice is paid, and mentions part payments', async () => {
    const id = await sentInvoice('Patil Boutique', 'accounts@patil.example', -1);
    await t
      .http()
      .post(`/api/invoices/${id}/payments`)
      .set(owner)
      .send({ date: day(0), amount: 50_000, method: 'upi' })
      .expect(201);
    await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect(t.mailer.sent[0]!.text).toContain('Balance due: ₹550.00 (of ₹1,050.00');

    const id2 = await sentInvoice('Shah Fabrics', 'shah@example.com', 0);
    await t
      .http()
      .post(`/api/invoices/${id2}/payments`)
      .set(owner)
      .send({ date: day(0), amount: 105_000, method: 'cash' })
      .expect(201);
    const preview = await t.http().get('/api/reminders/preview').set(owner).expect(200);
    expect(preview.body.map((p: { invoiceId: string }) => p.invoiceId)).toEqual([id]);
  });

  it('records failed sends and retries them on the next run', async () => {
    await sentInvoice('Patil Boutique', 'accounts@patil.example', -1);
    t.mailer.failFor.add('accounts@patil.example');
    const failed = await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect(failed.body).toMatchObject({ sent: 0, failed: 1 });
    expect(failed.body.reminders[0].error).toBe('SMTP server refused the message');
    const list = await t.http().get('/api/reminders?status=failed').set(owner).expect(200);
    expect(list.body.data[0]).toMatchObject({ status: 'failed', error: 'SMTP server refused the message' });

    t.mailer.failFor.clear();
    const retried = await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect(retried.body).toMatchObject({ sent: 1, failed: 0 });
    expect(t.reminders.rows[0]).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('previews another day', async () => {
    await sentInvoice('Patil Boutique', 'accounts@patil.example', 10);
    expect((await t.http().get('/api/reminders/preview').set(owner).expect(200)).body).toEqual([]);
    const later = await t
      .http()
      .get(`/api/reminders/preview?today=${day(25)}`)
      .set(owner)
      .expect(200);
    expect(later.body[0].step).toEqual({ kind: 'overdue', offsetDays: 15 });
    await t.http().get('/api/reminders/preview?today=tomorrow').set(owner).expect(400);
  });

  it('keeps businesses apart and limits sending to owners and accountants', async () => {
    await sentInvoice('Patil Boutique', 'accounts@patil.example', -1);
    expect((await t.http().get('/api/reminders/preview').set(other).expect(200)).body).toEqual([]);
    expect((await t.http().post('/api/reminders/run').set(other).expect(200)).body.sent).toBe(0);
    await t.http().post('/api/reminders/run').set(owner).expect(200);
    expect((await t.http().get('/api/reminders').set(other).expect(200)).body.total).toBe(0);

    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'V', email: 'v@example.com', password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t.http().post('/api/auth/login').send({ email: 'v@example.com', password: 'ledger-2026' });
    const viewer = bearer(login.body.tokens.accessToken);
    await t.http().get('/api/reminders').set(viewer).expect(200);
    await t.http().post('/api/reminders/run').set(viewer).expect(403);
    await t.http().post('/api/reminders/run').expect(401);
  });
});

describe('daily jobs', () => {
  it('runs recurring invoices and reminders for every business once a day after the set hour', async () => {
    await sentInvoice('Patil Boutique', 'accounts@patil.example', -1);
    const customer = (await t.http().post('/api/customers').set(owner).send({ name: 'Monthly Co', stateCode: '27' }))
      .body;
    const recurring = await t
      .http()
      .post('/api/recurring-invoices')
      .set(owner)
      .send({
        customerId: customer.id,
        frequency: 'monthly',
        startDate: todayIn(),
        items: [{ description: 'Retainer', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
      })
      .expect(201);
    await sentInvoice('Delhi Fabrics', 'delhi@example.com', -1, other);
    const expired = [...t.store.tokens.values()][0]!;
    expired.expiresAt = new Date('2000-01-01T00:00:00Z');
    const tokensBefore = t.store.tokens.size;

    const jobs = new DailyJobs(
      { enabled: true, hour: 9, checkEveryMs: 60_000 },
      t.app.get(RemindersService),
      t.app.get(RecurringService),
      t.store,
      () => t.clock.now,
    );
    // 08:30 in India is before the hour: nothing runs.
    t.clock.now = new Date(`${todayIn()}T03:00:00Z`);
    expect(await jobs.tick()).toBe(false);
    // 09:30 in India: runs once.
    t.clock.now = new Date(`${todayIn()}T04:00:00Z`);
    expect(await jobs.tick()).toBe(true);
    expect(t.mailer.sent.map((m) => m.to).sort()).toEqual(['accounts@patil.example', 'delhi@example.com']);
    expect(t.store.tokens.size).toBe(tokensBefore - 1);
    const schedule = await t.http().get(`/api/recurring-invoices/${recurring.body.id}`).set(owner).expect(200);
    expect(schedule.body.invoices).toHaveLength(1);
    expect(schedule.body.lastDate).toBe(todayIn());
    expect(await jobs.tick()).toBe(false);
    expect(t.mailer.sent).toHaveLength(2);
  });

  it('reads its settings and the hour in India', () => {
    expect(loadSchedulerConfig({})).toMatchObject({ enabled: false, hour: 9 });
    expect(loadSchedulerConfig({ REMINDERS_ENABLED: 'true', REMINDER_HOUR: '7' })).toMatchObject({
      enabled: true,
      hour: 7,
    });
    expect(() => loadSchedulerConfig({ REMINDER_HOUR: '24' })).toThrow(/REMINDER_HOUR/);
    expect(() => loadSchedulerConfig({ REMINDERS_ENABLED: 'yes' })).toThrow(/REMINDERS_ENABLED/);
    expect(hourIn('Asia/Kolkata', new Date('2026-12-18T18:45:00Z'))).toBe(0);
    expect(hourIn('Asia/Kolkata', new Date('2026-12-18T03:30:00Z'))).toBe(9);
  });
});

describe('mail settings', () => {
  it('logs email by default and uses SMTP when a host is set', () => {
    expect(loadMailConfig({})).toEqual({ transport: 'console', from: 'InvoiceDesk <reminders@invoicedesk.localhost>' });
    expect(
      loadMailConfig({
        SMTP_HOST: 'smtp.ethereal.email',
        SMTP_USER: 'demo-user',
        SMTP_PASSWORD: testConfig.jwtSecret,
        MAIL_FROM: 'Asha Tailors <billing@asha.example>',
      }),
    ).toMatchObject({ transport: 'smtp', host: 'smtp.ethereal.email', port: 587, secure: false, user: 'demo-user' });
    expect(() => loadMailConfig({ SMTP_HOST: 'localhost', SMTP_PORT: '0' })).toThrow(/SMTP_PORT/);
    expect(() => loadMailConfig({ SMTP_HOST: 'localhost', SMTP_USER: 'x' })).toThrow(/SMTP_PASSWORD/);
  });
});
