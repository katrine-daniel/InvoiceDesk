import { INVOICE_STATUSES } from '@invoicedesk/shared';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

/** Where the interactive API docs are served (outside the `/api` prefix). */
export const DOCS_PATH = 'docs';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('InvoiceDesk API')
    .setDescription(
      'Invoices, payments and GST summaries for small businesses in India. ' +
        'Money is in paise (₹1 = 100 paise) and dates are YYYY-MM-DD. ' +
        `Invoice status is one of: ${INVOICE_STATUSES.join(', ')}. ` +
        'Sign in with POST /api/auth/login and send the access token as `Authorization: Bearer <token>`; ' +
        'every request only sees the data of the signed-in user’s business. ' +
        'Vendor bills are uploaded as PDF (multipart field `file`, at most 5 MB) and saved after review. ' +
        'Payments are recorded against sent invoices and update their status at once; reminder emails go out ' +
        'before and after the due date, each one only once.',
    )
    .setVersion('0.5.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Access token from POST /api/auth/login',
    })
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** Serves Swagger UI at /docs and the OpenAPI JSON at /docs-json. */
export function setupSwagger(app: INestApplication): void {
  SwaggerModule.setup(DOCS_PATH, app, () => buildOpenApiDocument(app), {
    customSiteTitle: 'InvoiceDesk API docs',
  });
}
