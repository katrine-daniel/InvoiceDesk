import type { BillDetail } from '@invoicedesk/shared';
import { describe, expect, it } from 'vitest';
import { apiRequest } from '../lib/api';
import { billFormValues, billToFormValues, parseBillForm, pdfFileProblem, type BillFormValues } from '../lib/bills';

const values = (overrides: Partial<BillFormValues> = {}): BillFormValues => ({
  vendorName: 'Sharma Paper Mart (demo)',
  vendorGstin: '27aaaaa0000a1z5',
  billNumber: 'spm/26-27/0142',
  billDate: '2026-12-05',
  taxable: '10,000',
  cgst: '900',
  sgst: '900.00',
  igst: '',
  total: '₹ 11,800',
  notes: '',
  ...overrides,
});

describe('pdfFileProblem', () => {
  it('accepts a PDF and refuses missing, empty, large or other files', () => {
    expect(pdfFileProblem({ name: 'bill.pdf', size: 1000, type: 'application/pdf' })).toBeNull();
    expect(pdfFileProblem({ name: 'BILL.PDF', size: 1000, type: '' })).toBeNull();
    expect(pdfFileProblem(null)).toMatch(/Choose a PDF/);
    expect(pdfFileProblem({ name: '', size: 0, type: 'application/octet-stream' })).toMatch(/Choose a PDF/);
    expect(pdfFileProblem({ name: 'bill.pdf', size: 0, type: 'application/pdf' })).toMatch(/empty/);
    expect(pdfFileProblem({ name: 'bill.pdf', size: 6 * 1024 * 1024, type: 'application/pdf' })).toMatch(/5 MB/);
    expect(pdfFileProblem({ name: 'photo.jpg', size: 1000, type: 'image/jpeg' })).toMatch(/Only PDF/);
  });
});

describe('bill form', () => {
  it('turns typed rupees into a valid request', () => {
    const parsed = parseBillForm(values());
    expect(parsed).toEqual({
      ok: true,
      data: {
        vendorName: 'Sharma Paper Mart (demo)',
        vendorGstin: '27AAAAA0000A1Z5',
        billNumber: 'SPM/26-27/0142',
        billDate: '2026-12-05',
        taxable: 1_000_000,
        cgst: 90_000,
        sgst: 90_000,
        igst: 0,
        total: 1_180_000,
      },
    });
  });

  it('uses the total as the taxable value for a bill without GST', () => {
    const parsed = parseBillForm(values({ taxable: '', cgst: '', sgst: '', total: '500' }));
    expect(parsed.ok && parsed.data).toMatchObject({ taxable: 50_000, total: 50_000 });
  });

  it('reports bad amounts and missing fields by name', () => {
    const parsed = parseBillForm(values({ vendorName: '', cgst: 'nine hundred', billDate: '' }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors.cgst).toMatch(/amount in rupees/);
      expect(parsed.errors).toHaveProperty('vendorName');
      expect(parsed.errors).toHaveProperty('billDate');
    }
    const off = parseBillForm(values({ total: '12,000' }));
    expect(!off.ok && off.errors.total).toMatch(/taxable value plus GST/);
  });

  it('reads the form and fills it from a bill, leaving missing values empty', () => {
    const form = new FormData();
    form.set('vendorName', 'X');
    form.set('total', '10');
    expect(billFormValues(form)).toMatchObject({ vendorName: 'X', total: '10', billNumber: '' });
    const bill = {
      vendorName: 'Ganesh Inks',
      vendorGstin: null,
      billNumber: null,
      billDate: '2026-11-03',
      taxable: 10_000_000,
      cgst: null,
      sgst: null,
      igst: 1_800_000,
      total: 11_800_000,
      notes: null,
    } as unknown as BillDetail;
    expect(billToFormValues(bill)).toEqual({
      vendorName: 'Ganesh Inks',
      vendorGstin: '',
      billNumber: '',
      billDate: '2026-11-03',
      taxable: '100000.00',
      cgst: '',
      sgst: '',
      igst: '18000.00',
      total: '118000.00',
      notes: '',
    });
  });
});

describe('apiRequest with a file', () => {
  it('sends FormData as multipart and passes back the existing bill on 409', async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      seen = init;
      return new Response(JSON.stringify({ message: 'This PDF has already been uploaded', billId: 'bill_1' }), {
        status: 409,
      });
    }) as typeof fetch;
    const body = new FormData();
    body.set('file', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'bill.pdf');
    const result = await apiRequest('http://api.test', '/bills/upload', {
      method: 'POST',
      token: 't',
      body,
      fetchImpl,
    });
    expect(seen?.body).toBe(body);
    expect(new Headers(seen?.headers).has('content-type')).toBe(false);
    expect(result).toEqual({
      ok: false,
      status: 409,
      message: 'This PDF has already been uploaded',
      errors: undefined,
      billId: 'bill_1',
    });
  });
});
