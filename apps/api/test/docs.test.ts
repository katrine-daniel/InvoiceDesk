import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './support';

describe('API docs', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('serves Swagger UI at /docs without signing in', async () => {
    const res = await t.http().get('/docs').redirects(1).expect(200);
    expect(res.text).toContain('swagger-ui');
    expect(res.text).toContain('InvoiceDesk API docs');
  });

  it('describes every endpoint in the OpenAPI document', async () => {
    const res = await t.http().get('/docs-json').expect(200);
    expect(res.body.info.title).toBe('InvoiceDesk API');
    expect(Object.keys(res.body.paths).sort()).toEqual([
      '/api/analytics',
      '/api/auth/login',
      '/api/auth/logout',
      '/api/auth/me',
      '/api/auth/refresh',
      '/api/auth/register',
      '/api/bank/imports',
      '/api/bank/imports/preview',
      '/api/bank/transactions',
      '/api/bank/transactions/unmatched',
      '/api/bank/transactions/{id}/match',
      '/api/bills',
      '/api/bills/upload',
      '/api/bills/{id}',
      '/api/bills/{id}/document',
      '/api/business',
      '/api/customers',
      '/api/customers/{id}',
      '/api/customers/{id}/statement',
      '/api/customers/{id}/statement/pdf',
      '/api/expenses',
      '/api/expenses/{id}',
      '/api/health',
      '/api/invoices',
      '/api/invoices/summary',
      '/api/invoices/{id}',
      '/api/invoices/{id}/cancel',
      '/api/invoices/{id}/send',
      '/api/invoices/{invoiceId}/credit-notes',
      '/api/invoices/{invoiceId}/payments',
      '/api/invoices/{invoiceId}/payments/{paymentId}',
      '/api/products',
      '/api/products/{id}',
      '/api/quotations',
      '/api/quotations/{id}',
      '/api/quotations/{id}/accept',
      '/api/quotations/{id}/convert',
      '/api/quotations/{id}/decline',
      '/api/quotations/{id}/pdf',
      '/api/quotations/{id}/send',
      '/api/recurring-invoices',
      '/api/recurring-invoices/generate',
      '/api/recurring-invoices/{id}',
      '/api/recurring-invoices/{id}/generate',
      '/api/recurring-invoices/{id}/pause',
      '/api/recurring-invoices/{id}/resume',
      '/api/reminders',
      '/api/reminders/preview',
      '/api/reminders/run',
      '/api/reports/gst',
      '/api/reports/gst/pdf',
      '/api/reports/gst/xlsx',
      '/api/users',
    ]);
    const statusParam = res.body.paths['/api/invoices'].get.parameters.find(
      (p: { name: string }) => p.name === 'status',
    );
    expect(statusParam.schema.enum).toContain('overdue');
  });

  it('documents bearer sign-in and request bodies from the shared schemas', async () => {
    const res = await t.http().get('/docs-json').expect(200);
    expect(res.body.components.securitySchemes.bearer).toMatchObject({ type: 'http', scheme: 'bearer' });
    expect(res.body.paths['/api/invoices'].get.security).toEqual([{ bearer: [] }]);
    const register = res.body.paths['/api/auth/register'].post.requestBody.content['application/json'].schema;
    expect(register.required).toEqual(expect.arrayContaining(['businessName', 'email', 'password', 'stateCode']));
    expect(register.properties.password.minLength).toBe(8);
    const invoice = res.body.paths['/api/invoices'].post.requestBody.content['application/json'].schema;
    expect(invoice.required).toEqual(expect.arrayContaining(['customerId', 'issueDate', 'dueDate', 'items']));
    expect(invoice.properties.items.items.properties.gstRate).toBeDefined();
    const payment =
      res.body.paths['/api/invoices/{invoiceId}/payments'].post.requestBody.content['application/json'].schema;
    expect(payment.required).toEqual(expect.arrayContaining(['date', 'amount', 'method']));
    expect(payment.properties.method.enum).toContain('upi');
  });

  it('documents the PDF upload as multipart with a binary file', async () => {
    const res = await t.http().get('/docs-json').expect(200);
    const upload = res.body.paths['/api/bills/upload'].post;
    expect(upload.requestBody.content['multipart/form-data'].schema.properties.file).toMatchObject({
      type: 'string',
      format: 'binary',
    });
    expect(Object.keys(upload.responses)).toEqual(expect.arrayContaining(['201', '409', '413', '415', '422']));
    const save = res.body.paths['/api/bills/{id}'].put.requestBody.content['application/json'].schema;
    expect(save.required).toEqual(expect.arrayContaining(['vendorName', 'billNumber', 'billDate', 'total']));
  });
});
