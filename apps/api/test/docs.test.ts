import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HealthController } from '../src/health.controller';
import { INVOICE_SOURCE } from '../src/invoices/invoice-source';
import { InvoicesController } from '../src/invoices/invoices.controller';
import { InvoicesService } from '../src/invoices/invoices.service';
import { setupSwagger } from '../src/swagger';

describe('API docs', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController, InvoicesController],
      providers: [InvoicesService, { provide: INVOICE_SOURCE, useValue: { listInvoices: async () => [] } }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Swagger UI at /docs', async () => {
    const res = await request(app.getHttpServer()).get('/docs').redirects(1).expect(200);
    expect(res.text).toContain('swagger-ui');
    expect(res.text).toContain('InvoiceDesk API docs');
  });

  it('describes every endpoint in the OpenAPI document', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(res.body.info.title).toBe('InvoiceDesk API');
    expect(Object.keys(res.body.paths).sort()).toEqual(['/api/health', '/api/invoices', '/api/invoices/summary']);
    const statusParam = res.body.paths['/api/invoices'].get.parameters.find(
      (p: { name: string }) => p.name === 'status',
    );
    expect(statusParam.schema.enum).toContain('overdue');
  });
});
