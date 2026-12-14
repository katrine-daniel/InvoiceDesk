# InvoiceDesk

Invoice tracking for small businesses in India. Upload bills, see what is paid, due or overdue, remind customers before they are late, and export a GST-ready report for your accountant.

> **Status:** early development. The invoice rules, database, a read-only API with Swagger docs and the invoice dashboard are built and tested. Sign-in comes next. Progress is recorded day by day in [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md). See the [roadmap](#roadmap).

## Why

A shop, workshop or agency with a handful of people loses hours every week to invoices: bills arrive as WhatsApp photos, email PDFs and paper, nobody is sure which ones are paid, customers need chasing, and every month someone retypes it all into Excel for GST. InvoiceDesk keeps every invoice in one place and does that bookkeeping for you.

## What it will do

| Feature              | Description                                                                           |
| -------------------- | ------------------------------------------------------------------------------------- |
| Invoice register     | Every invoice with its status: draft, due, partially paid, overdue, paid or cancelled |
| Upload and auto-fill | Read the invoice number, dates, amounts, GST and party name from a PDF or photo       |
| Reminders            | Email (and later WhatsApp) reminders before and after the due date                    |
| GST report           | Monthly Excel/PDF with taxable value, CGST, SGST and IGST                             |
| Bank reconciliation  | Match payments from a bank statement CSV to open invoices                             |
| Dashboard            | Outstanding and overdue money, slow payers, monthly cash flow                         |

## Project layout

```
packages/shared   Invoice rules and types shared by the API and the web app (no I/O, fully unit-tested)
packages/db       Database schema, migrations and demo seed (Prisma + PostgreSQL)
apps/api          REST API (NestJS) with Swagger docs at /docs
apps/web          Web app (Next.js + Tailwind)
```

### Rules in `@invoicedesk/shared`

- **Money is stored in paise** (whole numbers), so totals never pick up floating-point errors.
- **GST per line**: intra-state supplies split tax into CGST and SGST (the odd paisa goes to SGST so the two always add up); inter-state supplies charge IGST.
- **Payment status is derived, not stored**: an issued invoice is _paid_ once settled, _overdue_ once its due date has passed with money owed, otherwise _partially paid_ or _due_. Drafts and cancelled invoices keep their own state.
- **Dates are calendar dates** (`YYYY-MM-DD`), and "today" is read in Indian time, so an invoice does not turn overdue at 5:30 am.

## Getting started

Requires Node.js 20 or later.

```bash
npm install
npm run build      # build all packages
npm test           # run the test suites
npm run lint
npm run format:check   # Prettier; `npm run format` fixes formatting
npm run typecheck
```

### Run the API with demo data

Needs a PostgreSQL database.

```bash
export DATABASE_URL=postgresql://user:password@localhost:5432/invoicedesk
npm run build
npm run migrate:deploy -w @invoicedesk/db
npm run seed -w @invoicedesk/db          # a fictional print shop with invoices in every status
npm start -w @invoicedesk/api            # http://localhost:4000/api
```

| Endpoint                           | Returns                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /api/health`                  | `{ "status": "ok" }`                                                                 |
| `GET /api/invoices?status=overdue` | Invoices with status, GST totals, balance due and days overdue. `status` is optional |
| `GET /api/invoices/summary`        | Outstanding, overdue and collected amounts (in paise) and a count per status         |

Both invoice endpoints take an optional `today=YYYY-MM-DD`; by default it is today's date in India.

Interactive API docs (Swagger UI) are at http://localhost:4000/docs, and the OpenAPI JSON at `/docs-json`.

The seed also creates a demo user, `owner@printnsign.example`, without a password; signing in arrives with authentication (day 2).

### Run the web app

```bash
npm run build
npm start -w @invoicedesk/web                                   # http://localhost:3000, with demo data
INVOICEDESK_API_URL=http://localhost:4000/api npm start -w @invoicedesk/web   # with data from the API
```

Without `INVOICEDESK_API_URL` (or if the API cannot be reached) the page shows a fictional demo business, and says so.

## Roadmap

| Day | Scope                                                                                                                             | State |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | Foundation: monorepo, shared rules, database (users, customers, invoices, items, payments), API, dashboard, Prettier, Swagger, CI | ✅    |
| 2   | Authentication: register, login, JWT access and refresh tokens, roles, per-business data isolation                                |       |
| 3   | Customer and invoice create/edit, line items, invoice numbering, search, filters, pagination                                      |       |
| 4   | PDF upload and auto-fill of invoice number, vendor, date, GST and amount                                                          |       |
| 5   | Payments (full and partial), history, email reminders for due and overdue invoices                                                |       |
| 6   | Monthly GST report (CGST/SGST/IGST) with Excel and PDF export                                                                     |       |
| 7   | Bank statement CSV import and reconciliation                                                                                      |       |
| 8   | Dashboard and analytics: cash flow, outstanding, top overdue customers                                                            |       |
| 9   | Testing and security: end-to-end tests, rate limiting, security headers, logging                                                  |       |
| 10  | Release: deployment guide, demo account, screenshots, v1.0.0                                                                      |       |

## License

[MIT](LICENSE) © 2026 Katrine Daniel
