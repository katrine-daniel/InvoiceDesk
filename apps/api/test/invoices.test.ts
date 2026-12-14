import 'reflect-metadata';
import type { Invoice } from '@invoicedesk/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HealthController } from '../src/health.controller';
import { INVOICE_SOURCE, type InvoiceSource } from '../src/invoices/invoice-source';
import { InvoicesController } from '../src/invoices/invoices.controller';
import { InvoicesService } from '../src/invoices/invoices.service';

const base = {
  customerName: 'Sharma Traders',
  issueDate: '2026-11-20',
  supplyType: 'intra_state',
  state: 'issued',
  // ₹1,000 + 18% GST = ₹1,180
  lines: [{ description: 'Shop board', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  payments: [],
} satisfies Omit<Invoice, 'id' | 'number' | 'dueDate'>;

const invoices: Invoice[] = [
  { ...base, id: 'a', number: 'PNS-001', dueDate: '2026-12-01' },
  { ...base, id: 'b', number: 'PNS-002', dueDate: '2026-12-20', payments: [{ date: '2026-12-05', amount: 18_000 }] },
  { ...base, id: 'c', number: 'PNS-003', dueDate: '2026-12-20', payments: [{ date: '2026-12-05', amount: 118_000 }] },
  { ...base, id: 'd', number: 'PNS-004', dueDate: '2026-12-31', state: 'draft' },
];

const source: InvoiceSource = { listInvoices: async () => invoices };

describe('Invoices API', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController, InvoicesController],
      providers: [InvoicesService, { provide: INVOICE_SOURCE, useValue: source }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports health', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200, { status: 'ok' });
  });

  it('lists invoices with status, totals and balance', async () => {
    const res = await request(app.getHttpServer()).get('/api/invoices?today=2026-12-10').expect(200);
    expect(
      res.body.map((i: { number: string; status: string; balanceDue: number }) => [i.number, i.status, i.balanceDue]),
    ).toEqual([
      ['PNS-001', 'overdue', 118_000],
      ['PNS-002', 'partially_paid', 100_000],
      ['PNS-003', 'paid', 0],
      ['PNS-004', 'draft', 0],
    ]);
    expect(res.body[0]).toMatchObject({
      daysOverdue: 9,
      totals: { taxable: 100_000, cgst: 9_000, sgst: 9_000, total: 118_000 },
    });
  });

  it('filters by status', async () => {
    const res = await request(app.getHttpServer()).get('/api/invoices?status=overdue&today=2026-12-10').expect(200);
    expect(res.body.map((i: { number: string }) => i.number)).toEqual(['PNS-001']);
  });

  it('returns dashboard totals', async () => {
    const res = await request(app.getHttpServer()).get('/api/invoices/summary?today=2026-12-10').expect(200);
    expect(res.body).toEqual({
      outstanding: 218_000,
      overdue: 118_000,
      collected: 136_000,
      counts: { draft: 1, cancelled: 0, paid: 1, partially_paid: 1, due: 0, overdue: 1 },
    });
  });

  it('rejects an unknown status or a bad date', async () => {
    await request(app.getHttpServer()).get('/api/invoices?status=late').expect(400);
    await request(app.getHttpServer()).get('/api/invoices?today=2026-02-30').expect(400);
  });
});
