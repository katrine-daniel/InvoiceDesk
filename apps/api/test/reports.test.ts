import type { BillDetail, Invoice } from '@invoicedesk/shared';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

const invoice = (over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-0001',
  customerName: 'Sharma Traders (demo)',
  issueDate: '2026-12-05',
  dueDate: '2026-12-30',
  supplyType: 'intra_state',
  state: 'sent',
  // ₹1,000 + 18% GST
  items: [{ description: 'Shop board', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
  payments: [],
  ...over,
});

const bill = (id: string, over: Partial<BillDetail> = {}): BillDetail => ({
  id,
  status: 'saved',
  vendorName: 'Paper Mart (demo)',
  vendorGstin: '27AAAAA0000A1Z5',
  billNumber: id,
  billDate: '2026-12-10',
  taxable: 10_000,
  cgst: 900,
  sgst: 900,
  igst: 0,
  total: 11_800,
  notes: null,
  fileName: `${id}.pdf`,
  fileSize: 1,
  pageCount: 1,
  uploadedAt: '2026-12-10T00:00:00Z',
  extraction: { fields: {}, missing: [], warnings: [] } as unknown as BillDetail['extraction'],
  ...over,
});

describe('GST report API', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  let otherAuth: { Authorization: string };
  const get = (url: string, headers = auth) => t.http().get(url).set(headers);

  beforeAll(async () => {
    t = await createTestApp();
    const mine = await registerBusiness(t);
    const other = await registerBusiness(t, { businessName: 'Other Shop (demo)', email: 'other@example.com' });
    t.invoices.set(mine.businessId, [
      invoice({ number: 'INV-0001' }),
      invoice({ number: 'INV-0002', supplyType: 'inter_state', dueDate: '2026-12-10' }),
      invoice({ number: 'INV-0003', state: 'draft' }),
      invoice({ number: 'INV-0004', issueDate: '2026-11-28' }),
    ]);
    t.invoices.set(other.businessId, [invoice({ number: 'OTH-0001' })]);
    for (const [businessId, b] of [
      [mine.businessId, bill('PM-1')],
      [mine.businessId, bill('PM-2', { status: 'needs_review' })],
      [other.businessId, bill('OT-1')],
    ] as const) {
      t.bills.bills.set(b.id, { businessId, bill: b, sha256: b.id, content: new Uint8Array() });
    }
    auth = { Authorization: `Bearer ${mine.accessToken}` };
    otherAuth = { Authorization: `Bearer ${other.accessToken}` };
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('reports output tax, input tax and net tax for a month', async () => {
    const res = await get('/api/reports/gst?month=2026-12').expect(200);
    expect(res.body).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-31',
      sales: { count: 2, taxable: 200_000, cgst: 9_000, sgst: 9_000, igst: 18_000, total: 236_000 },
      purchases: { count: 1, taxable: 10_000, cgst: 900, sgst: 900, igst: 0, total: 11_800 },
      netTax: { cgst: 8_100, sgst: 8_100, igst: 18_000, total: 34_200 },
    });
    expect(res.body.sales.invoices.map((i: { number: string }) => i.number)).toEqual(['INV-0001', 'INV-0002']);
    expect(res.body.sales.byRate).toEqual([{ rate: 18, taxable: 200_000, cgst: 9_000, sgst: 9_000, igst: 18_000 }]);
  });

  it('takes a date range and a payment status filter', async () => {
    const range = await get('/api/reports/gst?from=2026-11-01&to=2026-12-31').expect(200);
    expect(range.body.sales.count).toBe(3);
    // The clock in the tests says 15 Dec 2026, so INV-0002 (due 10 Dec) is overdue.
    const overdue = await get('/api/reports/gst?month=2026-12&status=overdue').expect(200);
    expect(overdue.body.sales.invoices.map((i: { number: string }) => i.number)).toEqual(['INV-0002']);
  });

  it('refuses a missing or invalid period', async () => {
    await get('/api/reports/gst').expect(400);
    await get('/api/reports/gst?month=2026-13').expect(400);
    await get('/api/reports/gst?from=2026-01-01&to=2027-06-01').expect(400);
    await get('/api/reports/gst?month=2026-12&status=draft').expect(400);
  });

  it('only covers the signed-in business, and needs sign-in', async () => {
    const res = await get('/api/reports/gst?month=2026-12', otherAuth).expect(200);
    expect(res.body.sales.invoices.map((i: { number: string }) => i.number)).toEqual(['OTH-0001']);
    expect(res.body.purchases.bills.map((b: { billNumber: string }) => b.billNumber)).toEqual(['OT-1']);
    await t.http().get('/api/reports/gst?month=2026-12').expect(401);
  });

  const binary = (url: string, headers = auth) =>
    get(url, headers)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

  /** Reads one file out of a zip made with deflate (enough for the workbooks the API writes). */
  const unzip = (zip: Buffer, name: string): string => {
    for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
      const size = zip.readUInt32LE(at + 18);
      const nameLength = zip.readUInt16LE(at + 26);
      const start = at + 30 + nameLength + zip.readUInt16LE(at + 28);
      if (zip.toString('utf8', at + 30, at + 30 + nameLength) === name)
        return inflateRawSync(zip.subarray(start, start + size)).toString('utf8');
      at = start + size;
    }
    throw new Error(`${name} is not in the zip`);
  };

  it('exports the report as an Excel workbook', async () => {
    const res = await binary('/api/reports/gst/xlsx?month=2026-12').expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(res.headers['content-disposition']).toBe('attachment; filename="gst-report-2026-12-01-to-2026-12-31.xlsx"');
    const zip = res.body as Buffer;
    expect(unzip(zip, 'xl/workbook.xml')).toContain('<sheet name="Purchases"');
    const summary = unzip(zip, 'xl/worksheets/sheet1.xml');
    expect(summary).toContain('2026-12-01 to 2026-12-31');
    expect(summary).toContain('<v>342</v>'); // net tax ₹342.00
    const sales = unzip(zip, 'xl/worksheets/sheet2.xml');
    expect(sales).toContain('INV-0002');
    expect(sales).not.toContain('INV-0003');
    expect(unzip(zip, 'xl/worksheets/sheet3.xml')).toContain('27AAAAA0000A1Z5');
  });

  it('exports the report as a PDF', async () => {
    const res = await binary('/api/reports/gst/pdf?month=2026-12&status=overdue').expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('attachment; filename="gst-report-2026-12-01-to-2026-12-31.pdf"');
    const pdf = (res.body as Buffer).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toContain('(INV-0002)');
    expect(pdf).not.toContain('(INV-0001)');
    expect(pdf).toContain('overdue only');
  });

  it('checks the period and sign-in for exports too', async () => {
    await get('/api/reports/gst/xlsx').expect(400);
    await get('/api/reports/gst/pdf?month=2026-13').expect(400);
    await t.http().get('/api/reports/gst/pdf?month=2026-12').expect(401);
  });
});
