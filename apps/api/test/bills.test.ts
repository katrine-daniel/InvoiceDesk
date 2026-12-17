import { MAX_BILL_FILE_BYTES } from '@invoicedesk/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { PdfReadError, type PdfTextReader } from '../src/bills/pdf-text';
import { makePdf, sampleBillLines } from './pdf';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function setUp(pdfReader?: PdfTextReader) {
  t = await createTestApp({ pdfReader });
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
}

async function addUser(role: 'accountant' | 'viewer') {
  const email = `${role}@example.com`;
  await t.http().post('/api/users').set(owner).send({ name: role, email, password: 'ledger-2026', role }).expect(201);
  const res = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
  return bearer(res.body.tokens.accessToken);
}

function upload(
  auth: { Authorization: string },
  file: Buffer,
  { name = 'bill.pdf', type = 'application/pdf' }: { name?: string; type?: string } = {},
) {
  return t.http().post('/api/bills/upload').set(auth).attach('file', file, { filename: name, contentType: type });
}

const corrected = {
  vendorName: 'Sharma Paper Mart (demo)',
  vendorGstin: '27AAAAA0000A1Z5',
  billNumber: 'SPM/26-27/0142',
  billDate: '2026-12-05',
  taxable: 1_000_000,
  cgst: 90_000,
  sgst: 90_000,
  total: 1_180_000,
};

afterEach(async () => {
  await t.app.close();
});

describe('bill upload and extraction', () => {
  it('reads a real PDF, stores it for review and serves it back', async () => {
    await setUp();
    const pdf = makePdf(sampleBillLines);
    const res = await upload(owner, pdf, { name: '../Sharma "Dec".pdf' }).expect(201);
    expect(res.body).toMatchObject({
      status: 'needs_review',
      vendorName: 'Sharma Paper Mart (demo)',
      vendorGstin: '27AAAAA0000A1Z5',
      billNumber: 'SPM/26-27/0142',
      billDate: '2026-12-05',
      taxable: 1_000_000,
      cgst: 90_000,
      sgst: 90_000,
      igst: null,
      total: 1_180_000,
      fileName: 'Sharma Dec.pdf',
      fileSize: pdf.length,
      pageCount: 1,
    });
    expect(res.body.extraction.missing).toEqual([]);

    const list = await t.http().get('/api/bills').set(owner).expect(200);
    expect(list.body).toMatchObject({ total: 1, page: 1 });
    expect(list.body.data[0]).not.toHaveProperty('extraction');

    const doc = await t
      .http()
      .get(`/api/bills/${res.body.id}/document`)
      .set(owner)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(doc.headers['content-type']).toBe('application/pdf');
    expect(doc.headers['x-content-type-options']).toBe('nosniff');
    expect(doc.headers['content-disposition']).toBe('inline; filename="Sharma Dec.pdf"');
    expect(Buffer.compare(doc.body as Buffer, pdf)).toBe(0);
  });

  it('stores a PDF without text with every field missing', async () => {
    await setUp();
    const res = await upload(owner, makePdf([])).expect(201);
    expect(res.body.vendorName).toBeNull();
    expect(res.body.extraction).toMatchObject({
      textLength: 0,
      missing: ['vendorName', 'billNumber', 'billDate', 'total'],
    });
    expect(res.body.extraction.warnings[0]).toMatch(/scanned image/);
  });

  it('refuses a missing, empty, oversized or non-PDF file', async () => {
    await setUp();
    const none = await t.http().post('/api/bills/upload').set(owner).expect(400);
    expect(none.body.errors).toHaveProperty('file');
    await upload(owner, Buffer.alloc(0)).expect(400);
    await t
      .http()
      .post('/api/bills/upload')
      .set(owner)
      .attach('document', makePdf(sampleBillLines), 'bill.pdf')
      .expect(400);

    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX_BILL_FILE_BYTES)]);
    const tooBig = await upload(owner, big).expect(413);
    expect(tooBig.body.message).toMatch(/larger than 5 MB/);

    // The bytes decide, not the name or the claimed type.
    await upload(owner, Buffer.from('<html><script>alert(1)</script></html>'), { name: 'bill.pdf' }).expect(415);
    await upload(owner, makePdf(sampleBillLines), { type: 'text/html' }).expect(415);
    expect(t.bills.bills.size).toBe(0);
  });

  it('answers 422 for damaged PDFs and PDFs with too many pages', async () => {
    await setUp();
    const damaged = await upload(owner, Buffer.from('%PDF-1.4\nthis is not really a pdf')).expect(422);
    expect(damaged.body).toMatchObject({ reason: 'unreadable', message: expect.stringMatching(/damaged/) });
    const long = await upload(owner, makePdf(sampleBillLines, { extraPages: 20 })).expect(422);
    expect(long.body).toMatchObject({ reason: 'too_many_pages' });
    expect(t.bills.bills.size).toBe(0);
  });

  it('answers 422 for password-protected PDFs and slow reads', async () => {
    let failure: unknown = Object.assign(new Error('No password given'), { name: 'PasswordException' });
    await setUp({
      read: async () => {
        throw failure instanceof PdfReadError
          ? failure
          : (await import('../src/bills/pdf-text')).toPdfReadError(failure);
      },
    });
    const locked = await upload(owner, makePdf(sampleBillLines)).expect(422);
    expect(locked.body).toMatchObject({ reason: 'encrypted', message: expect.stringMatching(/password/) });
    failure = new PdfReadError('timeout', 'Reading this PDF took too long. Try a smaller file.');
    const slow = await upload(owner, makePdf(sampleBillLines)).expect(422);
    expect(slow.body.reason).toBe('timeout');
  });

  it('refuses the same PDF twice, naming the first bill', async () => {
    await setUp();
    const pdf = makePdf(sampleBillLines);
    const first = await upload(owner, pdf).expect(201);
    const again = await upload(owner, pdf, { name: 'copy.pdf' }).expect(409);
    expect(again.body).toMatchObject({ billId: first.body.id });
    // Another business may upload the same file.
    await upload(other, pdf).expect(201);
  });
});

describe('reviewing and saving bills', () => {
  it('saves corrected details, then filters by status', async () => {
    await setUp();
    const { body } = await upload(owner, makePdf(['Unreadable header', 'Total 11,800.00'])).expect(201);
    expect(body.extraction.missing).toEqual(['billNumber', 'billDate']);

    const bad = await t
      .http()
      .put(`/api/bills/${body.id}`)
      .set(owner)
      .send({ ...corrected, total: 1_200_000 })
      .expect(400);
    expect(bad.body.errors).toHaveProperty('total');

    const saved = await t.http().put(`/api/bills/${body.id}`).set(owner).send(corrected).expect(200);
    expect(saved.body).toMatchObject({ ...corrected, igst: 0, status: 'saved', notes: null });
    // What extraction found at upload stays as it was.
    expect(saved.body.extraction.missing).toEqual(['billNumber', 'billDate']);

    await upload(owner, makePdf(['Another bill'])).expect(201);
    const reviewed = await t.http().get('/api/bills?status=saved').set(owner).expect(200);
    expect(reviewed.body.total).toBe(1);
    const pending = await t.http().get('/api/bills?status=needs_review').set(owner).expect(200);
    expect(pending.body.total).toBe(1);
    const found = await t.http().get('/api/bills?search=spm/26').set(owner).expect(200);
    expect(found.body.data.map((b: { id: string }) => b.id)).toEqual([body.id]);
  });

  it("refuses to save a vendor's bill number twice", async () => {
    await setUp();
    const a = await upload(owner, makePdf(['First copy'])).expect(201);
    const b = await upload(owner, makePdf(['Second copy'])).expect(201);
    await t.http().put(`/api/bills/${a.body.id}`).set(owner).send(corrected).expect(200);
    const dup = await t.http().put(`/api/bills/${b.body.id}`).set(owner).send(corrected).expect(409);
    expect(dup.body).toMatchObject({ billId: a.body.id, errors: { billNumber: expect.any(String) } });
    // Saving the same bill again (an edit) is fine.
    await t
      .http()
      .put(`/api/bills/${a.body.id}`)
      .set(owner)
      .send({ ...corrected, notes: 'Paid by UPI' })
      .expect(200);
  });

  it('lets accountants upload and viewers only read', async () => {
    await setUp();
    const accountant = await addUser('accountant');
    const viewer = await addUser('viewer');
    const { body } = await upload(accountant, makePdf(sampleBillLines)).expect(201);
    await t.http().get('/api/bills').set(viewer).expect(200);
    await t.http().get(`/api/bills/${body.id}`).set(viewer).expect(200);
    await upload(viewer, makePdf(['Viewer bill'])).expect(403);
    await t.http().put(`/api/bills/${body.id}`).set(viewer).send(corrected).expect(403);
    await t.http().delete(`/api/bills/${body.id}`).set(viewer).expect(403);
  });

  it("never shows or changes another business's bills", async () => {
    await setUp();
    const { body } = await upload(owner, makePdf(sampleBillLines)).expect(201);
    await t.http().get(`/api/bills/${body.id}`).set(other).expect(404);
    await t.http().get(`/api/bills/${body.id}/document`).set(other).expect(404);
    await t.http().put(`/api/bills/${body.id}`).set(other).send(corrected).expect(404);
    await t.http().delete(`/api/bills/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/bills').set(other).expect(200)).body.total).toBe(0);
    await t.http().get('/api/bills').expect(401);
  });

  it('deletes a bill with its PDF', async () => {
    await setUp();
    const { body } = await upload(owner, makePdf(sampleBillLines)).expect(201);
    await t.http().delete(`/api/bills/${body.id}`).set(owner).expect(204);
    await t.http().get(`/api/bills/${body.id}`).set(owner).expect(404);
    await t.http().get(`/api/bills/${body.id}/document`).set(owner).expect(404);
  });
});
