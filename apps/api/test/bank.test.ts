import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const december = [
  'Txn Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.',
  '02/12/2026,UPI/PATIL BOUTIQUE/INV-0001,UTR123,,"1,180.00"',
  '03/12/2026,NEFT electricity bill,,250.00,',
  '04/12/2026,UPI tea,,50.00,',
  '04/12/2026,UPI tea,,50.00,',
].join('\n');

// Overlaps December: the 3rd and 4th December lines again, plus one new line.
const overlap = [
  'Txn Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.',
  '03/12/2026,NEFT electricity bill,,250.00,',
  '04/12/2026,UPI tea,,50.00,',
  '04/12/2026,UPI tea,,50.00,',
  '05/12/2026,IMPS from Mehta Traders,IMPS777,,"5,000.00"',
].join('\n');

function upload(path: 'imports' | 'imports/preview', csv: string | Buffer, auth = owner, name = 'statement.csv') {
  const file = typeof csv === 'string' ? Buffer.from(csv) : csv;
  return t.http().post(`/api/bank/${path}`).set(auth).attach('file', file, { filename: name, contentType: 'text/csv' });
}

async function addUser(role: 'accountant' | 'viewer') {
  const email = `${role}@example.com`;
  await t.http().post('/api/users').set(owner).send({ name: role, email, password: 'ledger-2026', role }).expect(201);
  const res = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
  return bearer(res.body.tokens.accessToken);
}

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
});

afterEach(async () => {
  await t.app.close();
});

describe('bank statement import', () => {
  it('previews a statement without storing it', async () => {
    const res = await upload('imports/preview', december).expect(201);
    expect(res.body.summary).toEqual({ lines: 4, new: 4, duplicates: 0, moneyIn: 118_000, moneyOut: 35_000 });
    expect(res.body.repeatedRows).toEqual([5]);
    expect(res.body.lines[0]).toMatchObject({
      row: 2,
      date: '2026-12-02',
      description: 'UPI/PATIL BOUTIQUE/INV-0001',
      reference: 'UTR123',
      amount: 118_000,
      duplicate: false,
    });
    expect(t.bank.transactions).toHaveLength(0);
  });

  it('imports new lines and skips lines an earlier upload stored', async () => {
    const first = await upload('imports', december, owner, 'dec.csv').expect(201);
    expect(first.body.import).toMatchObject({
      fileName: 'dec.csv',
      lineCount: 4,
      duplicateCount: 0,
      uploadedBy: 'Asha',
    });

    const preview = await upload('imports/preview', overlap).expect(201);
    expect(preview.body.lines.map((l: { duplicate: boolean }) => l.duplicate)).toEqual([true, true, true, false]);

    const second = await upload('imports', overlap).expect(201);
    expect(second.body.summary).toMatchObject({ lines: 4, new: 1, duplicates: 3, moneyIn: 500_000, moneyOut: 0 });
    expect(second.body.import).toMatchObject({ lineCount: 1, duplicateCount: 3 });

    const again = await upload('imports', december).expect(201);
    expect(again.body.import).toMatchObject({ lineCount: 0, duplicateCount: 4 });

    const list = await t.http().get('/api/bank/transactions').set(owner).expect(200);
    expect(list.body).toHaveLength(5);
    expect(list.body[0]).toMatchObject({ date: '2026-12-05', amount: 500_000, reference: 'IMPS777' });
    const imports = await t.http().get('/api/bank/imports').set(owner).expect(200);
    expect(imports.body.map((i: { lineCount: number }) => i.lineCount)).toEqual([0, 1, 4]);
  });

  it('refuses a file with invalid rows as a whole', async () => {
    const csv = `${december}\n31/02/2026,Bad date,,10,\n06/12/2026,Bad amount,,ten,`;
    const res = await upload('imports', csv).expect(400);
    expect(res.body.message).toMatch(/2 invalid row/);
    expect(res.body.rows).toEqual([
      { row: 6, message: 'Unreadable date "31/02/2026".' },
      { row: 7, message: 'Unreadable amount.' },
    ]);
    expect(t.bank.transactions).toHaveLength(0);
  });

  it('refuses a missing, empty, headerless or binary file', async () => {
    await t.http().post('/api/bank/imports').set(owner).expect(400);
    await upload('imports', Buffer.alloc(0)).expect(400);
    const headerless = await upload('imports', 'a,b\n1,2').expect(400);
    expect(headerless.body.rows[0].message).toMatch(/No header row/);
    await upload('imports', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), owner, 'statement.xlsx').expect(415);
  });

  it('refuses files over 2 MB', async () => {
    await upload('imports', Buffer.alloc(2 * 1024 * 1024 + 1, 'a')).expect(413);
  });

  it('filters transactions by date and checks the range', async () => {
    await upload('imports', december).expect(201);
    const res = await t.http().get('/api/bank/transactions?from=2026-12-03&to=2026-12-03').set(owner).expect(200);
    expect(res.body.map((l: { description: string }) => l.description)).toEqual(['NEFT electricity bill']);
    await t.http().get('/api/bank/transactions?from=2026-12-05&to=2026-12-01').set(owner).expect(400);
    await t.http().get('/api/bank/transactions?from=yesterday').set(owner).expect(400);
  });

  it('keeps businesses apart: the same file is new to another business', async () => {
    await upload('imports', december).expect(201);
    const other = bearer(
      (await registerBusiness(t, { businessName: 'Other (demo)', email: 'o@example.com' })).accessToken,
    );
    const res = await upload('imports', december, other).expect(201);
    expect(res.body.import.lineCount).toBe(4);
    expect((await t.http().get('/api/bank/transactions').set(other).expect(200)).body).toHaveLength(4);
    expect((await t.http().get('/api/bank/imports').set(other).expect(200)).body).toHaveLength(1);
  });

  it('lets accountants import, viewers only read, and needs sign-in', async () => {
    const accountant = await addUser('accountant');
    const viewer = await addUser('viewer');
    await upload('imports', december, accountant).expect(201);
    await upload('imports', december, viewer).expect(403);
    await upload('imports/preview', december, viewer).expect(403);
    await t.http().get('/api/bank/transactions').set(viewer).expect(200);
    await t.http().get('/api/bank/imports').expect(401);
  });
});

describe('matching bank lines to invoices', () => {
  // ₹1,000 at 18% → ₹1,180, the amount of the 2 December line, which names INV-0001.
  async function newInvoice(name = 'Patil Boutique', send = true): Promise<string> {
    const customer = await t.http().post('/api/customers').set(owner).send({ name, stateCode: '27' }).expect(201);
    const items = [{ description: 'Alteration', quantity: 1, unitPrice: 100_000, gstRate: 18 }];
    const created = await t
      .http()
      .post('/api/invoices')
      .set(owner)
      .send({ customerId: customer.body.id, issueDate: '2026-11-20', dueDate: '2026-12-05', items })
      .expect(201);
    if (send) await t.http().post(`/api/invoices/${created.body.id}/send`).set(owner).expect(200);
    return created.body.id;
  }
  const lineId = (date: string) => t.bank.transactions.find((l) => l.date === date)!.id;
  const match = (id: string, invoiceId: string, auth = owner) =>
    t.http().post(`/api/bank/transactions/${id}/match`).set(auth).send({ invoiceId });

  it('suggests invoices for money received but pays nothing until a match is confirmed', async () => {
    const first = await newInvoice();
    const second = await newInvoice('Mehta Traders');
    await upload('imports', december).expect(201);

    const res = await t.http().get('/api/bank/transactions/unmatched').set(owner).expect(200);
    expect(res.body).toHaveLength(1); // money paid out is never listed
    expect(res.body[0]).toMatchObject({ date: '2026-12-02', amount: 118_000, match: null });
    expect(res.body[0].suggestions.map((s: { invoiceId: string }) => s.invoiceId)).toEqual([first, second]);
    expect(res.body[0].suggestions[0]).toMatchObject({ invoiceNumber: 'INV-0001', balanceDue: 118_000 });
    expect((await t.http().get(`/api/invoices/${first}/payments`).set(owner).expect(200)).body.status).not.toBe('paid');

    const confirmed = await match(lineId('2026-12-02'), first).expect(200);
    expect(confirmed.body).toMatchObject({ status: 'paid', balanceDue: 0 });
    expect(confirmed.body.payments[0]).toMatchObject({ amount: 118_000, method: 'bank_transfer', reference: 'UTR123' });
    expect((await t.http().get('/api/bank/transactions/unmatched').set(owner).expect(200)).body).toEqual([]);
    const all = await t.http().get('/api/bank/transactions').set(owner).expect(200);
    expect(all.body.find((l: { date: string }) => l.date === '2026-12-02').match).toMatchObject({
      invoiceId: first,
      invoiceNumber: 'INV-0001',
    });
  });

  it('refuses a second match, money paid out, unopened or unknown invoices and overpayments', async () => {
    const invoiceId = await newInvoice();
    const draft = await newInvoice('Draft Customer', false);
    await upload('imports', [december, '05/12/2026,IMPS big,,,"9,999.00"'].join('\n')).expect(201);
    const received = lineId('2026-12-02');

    await match(lineId('2026-12-03'), invoiceId).expect(400);
    await match(received, draft).expect(409);
    await match(received, 'nope').expect(404);
    await match('nope', invoiceId).expect(404);
    await t.http().post(`/api/bank/transactions/${received}/match`).set(owner).send({}).expect(400);
    const over = await match(lineId('2026-12-05'), invoiceId).expect(400);
    expect(over.body.errors.amount).toContain('balance due');

    await match(received, invoiceId).expect(200);
    await match(received, invoiceId).expect(409);
  });

  it('undoes a match, keeps businesses apart and lets only owners and accountants match', async () => {
    const invoiceId = await newInvoice();
    await upload('imports', december).expect(201);
    const id = lineId('2026-12-02');
    const viewer = await addUser('viewer');
    const accountant = await addUser('accountant');
    const other = bearer(
      (await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken,
    );

    await match(id, invoiceId, viewer).expect(403);
    await match(id, invoiceId, other).expect(404);
    await match(id, invoiceId, accountant).expect(200);
    await t.http().delete(`/api/bank/transactions/${id}/match`).set(other).expect(404);

    const undone = await t.http().delete(`/api/bank/transactions/${id}/match`).set(owner).expect(200);
    expect(undone.body).toMatchObject({ balanceDue: 118_000, payments: [] });
    await t.http().delete(`/api/bank/transactions/${id}/match`).set(owner).expect(409);
    expect((await t.http().get('/api/bank/transactions/unmatched').set(viewer).expect(200)).body).toHaveLength(1);
  });
});
