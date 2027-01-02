import { addDays, addMonths, todayIn } from '@invoicedesk/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RecurringService } from '../src/recurring/recurring.service';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };
let maharashtra: string;
let delhi: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
/** `n` days from today (India), as YYYY-MM-DD. */
const day = (n: number) => addDays(todayIn(), n);

// ₹2,000 a month at 18%.
const items = [{ description: 'Website maintenance', quantity: 1, unitPrice: 200_000, gstRate: 18 }];

const schedule = (over: object = {}) => ({
  customerId: maharashtra,
  frequency: 'weekly',
  startDate: day(0),
  items,
  ...over,
});
const create = (body: object, auth = owner) => t.http().post('/api/recurring-invoices').set(auth).send(body);
const act = (id: string, action: string, auth = owner) =>
  t.http().post(`/api/recurring-invoices/${id}/${action}`).set(auth).send();
const detail = async (id: string) => (await t.http().get(`/api/recurring-invoices/${id}`).set(owner).expect(200)).body;

beforeEach(async () => {
  t = await createTestApp();
  // The business is registered in Maharashtra (27).
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
  maharashtra = (await t.http().post('/api/customers').set(owner).send({ name: 'Patil Boutique', stateCode: '27' }))
    .body.id;
  delhi = (await t.http().post('/api/customers').set(owner).send({ name: 'Kapoor & Sons', stateCode: '07' })).body.id;
});

afterEach(async () => {
  await t.app.close();
});

describe('recurring invoice schedules', () => {
  it('creates a schedule with GST from the customer state and previews the next invoices', async () => {
    const { body } = await create(
      schedule({ customerId: delhi, frequency: 'monthly', notes: 'Thank you for your business' }),
    ).expect(201);
    expect(body).toMatchObject({
      status: 'active',
      frequency: 'monthly',
      startDate: day(0),
      endDate: null,
      dueInDays: 15,
      nextDate: day(0),
      lastDate: null,
      supplyType: 'inter_state',
      notes: 'Thank you for your business',
      customer: { name: 'Kapoor & Sons' },
      totals: { taxable: 200_000, igst: 36_000, total: 236_000 },
      invoices: [],
    });
    expect(body.upcoming).toHaveLength(6);
    expect(body.upcoming[1]).toEqual({ issueDate: addMonths(day(0), 1), dueDate: addDays(addMonths(day(0), 1), 15) });
  });

  it('writes one draft per date due by today, and nothing more when run again', async () => {
    const { body } = await create(schedule({ startDate: day(-14), dueInDays: 7, notes: 'Weekly' })).expect(201);
    const run = await act(body.id, 'generate').expect(200);
    expect(run.body.invoiceIds).toHaveLength(3);

    const drafts = (t.invoices.get([...t.invoices.keys()][0]!) ?? []).filter((i) => run.body.invoiceIds.includes(i.id));
    expect(drafts.map((i) => [i.issueDate, i.dueDate, i.state])).toEqual([
      [day(-14), day(-7), 'draft'],
      [day(-7), day(0), 'draft'],
      [day(0), day(7), 'draft'],
    ]);
    expect(drafts.map((i) => i.number)).toEqual(['INV-0001', 'INV-0002', 'INV-0003']);
    expect(t.invoiceStore.notes.get(drafts[0]!.id)).toBe('Weekly');

    expect((await act(body.id, 'generate').expect(200)).body.invoiceIds).toEqual([]);
    const after = await detail(body.id);
    expect(after).toMatchObject({ nextDate: day(7), lastDate: day(0) });
    expect(after.invoices.map((i: { number: string }) => i.number)).toEqual(['INV-0003', 'INV-0002', 'INV-0001']);
    const invoice = await t.http().get(`/api/invoices/${drafts[0]!.id}`).set(owner).expect(200);
    expect(invoice.body).toMatchObject({ state: 'draft', totals: { total: 236_000 } });
  });

  it('finishes after the end date', async () => {
    const { body } = await create(schedule({ startDate: day(-14), endDate: day(-7) })).expect(201);
    expect((await act(body.id, 'generate').expect(200)).body.invoiceIds).toHaveLength(2);
    expect(await detail(body.id)).toMatchObject({ status: 'finished', nextDate: null, upcoming: [] });
    const ended = await act(body.id, 'generate').expect(409);
    expect(ended.body.message).toMatch(/ended/);
  });

  it('pauses, refuses to generate while paused, and resumes from today without the missed dates', async () => {
    const { body } = await create(schedule({ startDate: day(-21) })).expect(201);
    expect((await act(body.id, 'pause').expect(200)).body).toMatchObject({ status: 'paused', upcoming: [] });
    await act(body.id, 'pause').expect(409);
    await act(body.id, 'generate').expect(409);
    const resumed = await act(body.id, 'resume').expect(200);
    expect(resumed.body).toMatchObject({ status: 'active', nextDate: day(0) });
    expect((await act(body.id, 'generate').expect(200)).body.invoiceIds).toHaveLength(1);
    await act(body.id, 'resume').expect(409);
  });

  it('works the next date out again on edit, after the drafts already written', async () => {
    const { body } = await create(schedule({ startDate: day(-14) })).expect(201);
    await act(body.id, 'generate').expect(200);
    const res = await t
      .http()
      .patch(`/api/recurring-invoices/${body.id}`)
      .set(owner)
      .send({ frequency: 'monthly', customerId: delhi, dueInDays: 30 })
      .expect(200);
    expect(res.body).toMatchObject({
      frequency: 'monthly',
      nextDate: addMonths(day(-14), 1),
      supplyType: 'inter_state',
      dueInDays: 30,
    });
    const early = await t
      .http()
      .patch(`/api/recurring-invoices/${body.id}`)
      .set(owner)
      .send({ endDate: day(-30) })
      .expect(400);
    expect(early.body.errors).toEqual({ endDate: 'The schedule cannot end before it starts' });
    const reopened = await t
      .http()
      .patch(`/api/recurring-invoices/${body.id}`)
      .set(owner)
      .send({ endDate: null })
      .expect(200);
    expect(reopened.body.endDate).toBeNull();
  });

  it('runs every due schedule of the business at once, and of every business in the daily job', async () => {
    const a = (await create(schedule({ startDate: day(-7) })).expect(201)).body;
    await create(schedule({ startDate: day(3) })).expect(201);
    const paused = (await create(schedule({ startDate: day(-7) })).expect(201)).body;
    await act(paused.id, 'pause').expect(200);
    const res = await t.http().post('/api/recurring-invoices/generate').set(owner).send().expect(200);
    expect(res.body).toMatchObject({ schedules: 1 });
    expect(res.body.invoiceIds).toHaveLength(2);
    expect((await detail(a.id)).lastDate).toBe(day(0));

    const foreign = (await t.http().post('/api/customers').set(other).send({ name: 'Elsewhere', stateCode: '27' }))
      .body;
    await create(schedule({ customerId: foreign.id, startDate: day(-1) }), other).expect(201);
    const summary = await t.app.get(RecurringService).runAll(day(0));
    expect(summary).toEqual({ schedules: 1, invoices: 1, failed: 0 });
    expect(await t.app.get(RecurringService).runAll(day(0))).toEqual({ schedules: 0, invoices: 0, failed: 0 });
  });

  it('lists schedules by status and customer, and deletes a schedule but keeps its invoices', async () => {
    const a = (await create(schedule({ startDate: day(-7) })).expect(201)).body;
    const b = (await create(schedule({ customerId: delhi })).expect(201)).body;
    await act(b.id, 'pause').expect(200);
    const list = await t.http().get('/api/recurring-invoices').set(owner).expect(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toEqual([a.id, b.id]);
    const paused = await t.http().get('/api/recurring-invoices?status=paused').set(owner).expect(200);
    expect(paused.body.data.map((r: { id: string }) => r.id)).toEqual([b.id]);
    const kapoor = await t.http().get('/api/recurring-invoices?search=kapoor').set(owner).expect(200);
    expect(kapoor.body.total).toBe(1);

    const { invoiceIds } = (await act(a.id, 'generate').expect(200)).body;
    await t.http().delete(`/api/recurring-invoices/${a.id}`).set(owner).expect(204);
    await t.http().get(`/api/recurring-invoices/${a.id}`).set(owner).expect(404);
    await t.http().get(`/api/invoices/${invoiceIds[0]}`).set(owner).expect(200);
  });
});

describe('recurring invoice access', () => {
  it('refuses bad fields, customers of other businesses, viewers and other businesses', async () => {
    const invalid = await create({ customerId: maharashtra, frequency: 'daily', startDate: day(0), items: [] }).expect(
      400,
    );
    expect(Object.keys(invalid.body.errors).sort()).toEqual(['frequency', 'items']);
    const foreign = (await t.http().post('/api/customers').set(other).send({ name: 'Elsewhere', stateCode: '27' }))
      .body;
    const res = await create(schedule({ customerId: foreign.id })).expect(400);
    expect(res.body.errors).toEqual({ customerId: 'Choose one of your customers' });

    const email = 'viewer@example.com';
    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'viewer', email, password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
    const viewer = bearer(login.body.tokens.accessToken);
    await create(schedule(), viewer).expect(403);
    const { body } = await create(schedule()).expect(201);
    await t.http().get(`/api/recurring-invoices/${body.id}`).set(viewer).expect(200);
    await act(body.id, 'generate', viewer).expect(403);
    await t.http().post('/api/recurring-invoices/generate').set(viewer).send().expect(403);

    await t.http().get(`/api/recurring-invoices/${body.id}`).set(other).expect(404);
    await act(body.id, 'pause', other).expect(404);
    await t.http().delete(`/api/recurring-invoices/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/recurring-invoices').set(other).expect(200)).body.total).toBe(0);
    await t.http().get('/api/recurring-invoices').expect(401);
  });
});
