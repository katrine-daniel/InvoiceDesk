import type { Invoice } from '@invoicedesk/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

// ₹1,000 + 18% GST = ₹1,180 within the state.
const invoice = (customerId: string, over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-0001',
  customerId,
  customerName: 'Sharma Traders (demo)',
  issueDate: '2026-12-05',
  dueDate: '2026-12-30',
  supplyType: 'intra_state',
  state: 'sent',
  items: [{ description: 'Shop board', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
  payments: [],
  ...over,
});

describe('customer statement API', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  let otherAuth: { Authorization: string };
  let customerId: string;
  const get = (url: string, headers = auth) => t.http().get(url).set(headers);

  beforeAll(async () => {
    t = await createTestApp();
    t.clock.now = new Date('2026-12-31T06:00:00Z');
    const mine = await registerBusiness(t);
    const other = await registerBusiness(t, { businessName: 'Other Shop (demo)', email: 'other@example.com' });
    auth = { Authorization: `Bearer ${mine.accessToken}` };
    otherAuth = { Authorization: `Bearer ${other.accessToken}` };
    const customer = await t.customers.create(mine.businessId, {
      name: 'Sharma Traders (demo)',
      stateCode: '27',
      gstin: null,
      email: null,
      phone: null,
      address: 'Shop 4, MG Road\nPune',
    });
    const someoneElse = await t.customers.create(mine.businessId, {
      name: 'Mehta Stores (demo)',
      stateCode: '27',
      gstin: null,
      email: null,
      phone: null,
      address: null,
    });
    customerId = customer.id;
    t.invoices.set(mine.businessId, [
      invoice(customerId, {
        number: 'INV-0001',
        issueDate: '2026-03-20',
        payments: [{ date: '2026-04-10', amount: 18_000 }],
      }),
      invoice(customerId, { number: 'INV-0002', issueDate: '2026-12-05' }),
      invoice(customerId, { number: 'INV-0003', state: 'draft' }),
      invoice(someoneElse.id, { number: 'INV-0004', customerName: 'Mehta Stores (demo)' }),
    ]);
  });

  afterAll(() => t.app.close());

  it('defaults to the financial year so far, with the earlier invoice as the opening balance', async () => {
    const res = await get(`/api/customers/${customerId}/statement`).expect(200);
    expect(res.body).toMatchObject({
      from: '2026-04-01',
      to: '2026-12-31',
      customer: { id: customerId, name: 'Sharma Traders (demo)' },
      business: { name: expect.any(String) },
      customerDetails: { address: 'Shop 4, MG Road\nPune' },
      openingBalance: 118_000,
      totalInvoiced: 118_000,
      totalReceived: 18_000,
      closingBalance: 218_000,
    });
    expect(
      res.body.entries.map((e: { invoiceNumber: string; balance: number }) => [e.invoiceNumber, e.balance]),
    ).toEqual([
      ['INV-0001', 100_000],
      ['INV-0002', 218_000],
    ]);
  });

  it('takes a date range', async () => {
    const res = await get(`/api/customers/${customerId}/statement?from=2026-01-01&to=2026-03-31`).expect(200);
    expect(res.body).toMatchObject({ openingBalance: 0, totalInvoiced: 118_000, closingBalance: 118_000 });
  });

  it('refuses a bad range', async () => {
    await get(`/api/customers/${customerId}/statement?from=2026-01-01`).expect(400);
    await get(`/api/customers/${customerId}/statement?from=2026-05-01&to=2026-04-01`).expect(400);
    await get(`/api/customers/${customerId}/statement?from=2023-01-01&to=2026-01-01`).expect(400);
  });

  it('downloads the statement as a PDF', async () => {
    const res = await get(`/api/customers/${customerId}/statement/pdf?from=2026-04-01&to=2026-12-31`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="statement-sharma-traders-demo-2026-04-01-to-2026-12-31.pdf"',
    );
    expect(res.headers['cache-control']).toBe('private, no-store');
    const text = (res.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(Statement of account)');
    expect(text).toContain('(Invoice INV-0002)');
    expect(text).toContain('(Payment for INV-0001)');
    expect(text).toContain('(2,180.00 Dr)');
  });

  it("answers 404 for another business's customer and an unknown id", async () => {
    await get(`/api/customers/${customerId}/statement`, otherAuth).expect(404);
    await get(`/api/customers/${customerId}/statement/pdf`, otherAuth).expect(404);
    await get('/api/customers/nope/statement').expect(404);
  });

  it('needs a signed-in user', async () => {
    await t.http().get(`/api/customers/${customerId}/statement`).expect(401);
  });
});
