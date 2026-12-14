# InvoiceDesk

Invoice tracking for small businesses in India. Upload bills, see what is paid, due or overdue, remind customers before they are late, and export a GST-ready report for your accountant.

> **Status:** early development. The invoice rules, database, a read-only API and the invoice dashboard are built and tested. Creating and editing invoices comes next. See the [roadmap](#roadmap).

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
packages/shared   Invoice rules shared by the API and the web app (no I/O, fully unit-tested)
packages/db     Database schema, migrations and demo seed (Prisma + PostgreSQL)
apps/api        REST API (NestJS)
apps/web        Web app (Next.js + Tailwind)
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

### Run the web app

```bash
npm run build
npm start -w @invoicedesk/web                                   # http://localhost:3000, with demo data
INVOICEDESK_API_URL=http://localhost:4000/api npm start -w @invoicedesk/web   # with data from the API
```

Without `INVOICEDESK_API_URL` (or if the API cannot be reached) the page shows a fictional demo business, and says so.

## Roadmap

1. **Foundations** — monorepo, invoice rules, CI ✅
2. **Database** — businesses, customers, invoices, line items and payments ✅
3. **API** — invoice list with status filter and dashboard summary ✅ (create/update next)
4. **Web app** — invoice list and dashboard ✅
5. **Upload and auto-fill** from PDF, then photos
6. **Reminders** by email, then WhatsApp
7. **GST report** export
8. **Bank reconciliation**
9. **Demo** with sample data, hosted on GitHub Pages

## License

[MIT](LICENSE) © 2026 Katrine Daniel
