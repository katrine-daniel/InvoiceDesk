# InvoiceDesk

Invoice tracking for small businesses in India. Upload bills, see what is paid, due or overdue, remind customers before they are late, and export a GST-ready report for your accountant.

> **Status:** early development. The invoice rules, database, sign-in with roles, customers and invoices (create, edit, send, cancel, search, filter, page) in the API and the web app, and Swagger docs are built and tested. PDF upload comes next. Progress is logged in [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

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
packages/shared   Invoice rules, types and request validation shared by the API and the web app (no I/O, fully unit-tested)
packages/db       Database schema, migrations and demo seed (Prisma + PostgreSQL)
apps/api          REST API (NestJS) with Swagger docs at /docs
apps/web          Web app (Next.js + Tailwind)
scripts           End-to-end check of a running API (used by CI)
```

### Rules in `@invoicedesk/shared`

- **Money is stored in paise** (whole numbers), so totals never pick up floating-point errors.
- **GST per item**: an item's discount comes off before tax; intra-state supplies split tax into CGST and SGST (the odd paisa goes to SGST so the two always add up); inter-state supplies charge IGST. Which one applies follows from the customer's state code compared with the business's.
- **Invoice life**: a _draft_ can be edited or deleted; once _sent_ it is final and owed; a draft or a sent invoice without payments can be _cancelled_. Numbers are the business's prefix and a running number (`INV-0001`), given in the same transaction as the insert so two invoices never share one.
- **Payment status is derived, not stored**: a sent invoice is _paid_ once settled, _overdue_ once its due date has passed with money owed, otherwise _partially paid_ or _due_. Drafts and cancelled invoices keep their own state.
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
export JWT_SECRET="$(openssl rand -hex 32)"   # required: signs access tokens
npm run build
npm run migrate:deploy -w @invoicedesk/db
DEMO_PASSWORD='choose-a-password-1' npm run seed -w @invoicedesk/db   # a fictional print shop with invoices in every status
npm start -w @invoicedesk/api            # http://localhost:4000/api
```

The seed creates the demo owner `owner@printnsign.example` with the password you pass in `DEMO_PASSWORD` (none is stored in the repository; without it the demo user cannot sign in).

#### API environment

| Variable                   | Required | Default                 | Meaning                                                  |
| -------------------------- | -------- | ----------------------- | -------------------------------------------------------- |
| `DATABASE_URL`             | yes      |                         | PostgreSQL connection string                             |
| `JWT_SECRET`               | yes      |                         | Random string of 32+ characters that signs access tokens |
| `PORT`                     | no       | `4000`                  | Port to listen on                                        |
| `WEB_ORIGIN`               | no       | `http://localhost:3000` | Origin allowed by CORS                                   |
| `ACCESS_TOKEN_TTL_SECONDS` | no       | `900` (15 minutes)      | Access token lifetime                                    |
| `REFRESH_TOKEN_TTL_DAYS`   | no       | `30`                    | Refresh token lifetime                                   |
| `BCRYPT_ROUNDS`            | no       | `12`                    | Password hashing cost (4–15)                             |

#### Endpoints

Everything except health, sign-up, sign-in, refresh and logout needs `Authorization: Bearer <access token>`, and only ever returns the signed-in user's business.

| Endpoint                        | Who               | Does                                                                               |
| ------------------------------- | ----------------- | ---------------------------------------------------------------------------------- |
| `GET /api/health`               | anyone            | `{ "status": "ok" }`                                                               |
| `POST /api/auth/register`       | anyone            | Creates a business and its owner; returns `{ user, business, tokens }`             |
| `POST /api/auth/login`          | anyone            | Email and password; returns `{ user, business, tokens }`                           |
| `POST /api/auth/refresh`        | anyone            | Swaps a refresh token for a new pair. Each refresh token works once                |
| `POST /api/auth/logout`         | anyone            | Revokes a refresh token                                                            |
| `GET /api/auth/me`              | signed in         | The user and their business                                                        |
| `GET /api/business`             | signed in         | Business profile: name, GSTIN, state code                                          |
| `PATCH /api/business`           | owner             | Change the business profile                                                        |
| `GET /api/users`                | owner             | Everyone who can sign in to the business                                           |
| `POST /api/users`               | owner             | Add an owner, accountant or viewer with a first password                           |
| `GET /api/customers`            | signed in         | Customers by name, with `search`, `page`, `pageSize` and each one's `invoiceCount` |
| `GET /api/customers/:id`        | signed in         | One customer                                                                       |
| `POST /api/customers`           | owner, accountant | Add a customer (name, state code, optional GSTIN, email, phone, address)           |
| `PATCH /api/customers/:id`      | owner, accountant | Change a customer; `null` clears an optional field                                 |
| `DELETE /api/customers/:id`     | owner, accountant | Delete a customer without invoices (409 otherwise)                                 |
| `GET /api/invoices`             | signed in         | Invoices with status, GST totals, balance due and days overdue (see below)         |
| `GET /api/invoices/summary`     | signed in         | Outstanding, overdue and collected amounts (in paise) and a count per status       |
| `GET /api/invoices/:id`         | signed in         | One invoice with customer, items (each with its tax), payments and totals          |
| `POST /api/invoices`            | owner, accountant | Create a draft: `customerId`, `issueDate`, `dueDate`, `notes`, `items[]`           |
| `PATCH /api/invoices/:id`       | owner, accountant | Change a draft; `items` replaces every item                                        |
| `POST /api/invoices/:id/send`   | owner, accountant | Draft → sent                                                                       |
| `POST /api/invoices/:id/cancel` | owner, accountant | Draft or sent → cancelled (not when payments are recorded)                         |
| `DELETE /api/invoices/:id`      | owner, accountant | Delete a draft                                                                     |

`GET /api/invoices` takes `status` (`overdue`, `due`, `partially_paid`, `paid`, `draft`, `cancelled`), `search` (invoice number or customer name), `customerId`, `from`/`to` (invoice date), `sort` (`issueDate`, `dueDate`, `number`, `total`), `order` (`asc`/`desc`), `page` and `pageSize` (up to 100), and answers `{ data, page, pageSize, total, totalPages }`. An item is `{ description, quantity, unitPrice, gstRate, discount }` with prices and discounts in paise, up to three decimals of quantity, and GST 0, 5, 12, 18 or 28%. The owner sets the invoice number prefix with `PATCH /api/business { "invoicePrefix": "PNS" }`.

The invoice read endpoints take an optional `today=YYYY-MM-DD` for working out due and overdue; by default it is today's date in India.

Interactive API docs (Swagger UI) are at http://localhost:4000/docs, and the OpenAPI JSON at `/docs-json`. Use **Authorize** with an access token from `POST /api/auth/login`.

#### How sign-in works

- **Passwords** are hashed with bcrypt (cost 12) and must be 8–72 bytes with a letter and a digit. A wrong password and an unknown email get the same answer and take the same time.
- **Access tokens** are HS256 JWTs that last 15 minutes. On every request the API reloads the user, so a removed user is locked out at once.
- **Refresh tokens** are random 256-bit values, stored only as SHA-256 hashes, valid for 30 days. Each one works once and is replaced by a new one; presenting a used token again revokes every token from that sign-in (it was probably copied).
- **Roles**: `owner` (everything, including the business profile and team), `accountant` (invoices, payments, reports), `viewer` (read-only).
- **Data isolation**: the business always comes from the signed-in user, never from the URL or the request body.

### Run the web app

```bash
npm run build
npm start -w @invoicedesk/web                                   # http://localhost:3000, with demo data
INVOICEDESK_API_URL=http://localhost:4000/api npm start -w @invoicedesk/web   # with sign-in and data from the API
```

With `INVOICEDESK_API_URL` set, the dashboard asks you to sign in (`/login`) or create an account (`/register`). Tokens are kept in httpOnly cookies, and an expired access token is renewed with the refresh token without signing in again. Without `INVOICEDESK_API_URL` (or if the API cannot be reached) the page shows a fictional demo business, and says so.

Pages:

| Page                 | What it does                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `/`                  | Summary cards, search by number or customer, invoice-date range, status tabs, paged invoice list |
| `/invoices/new`      | New draft: customer, dates, any number of items with discounts, live CGST/SGST or IGST totals    |
| `/invoices/:id`      | The invoice with every item's tax; edit, send, cancel or delete depending on its state           |
| `/invoices/:id/edit` | Change a draft                                                                                   |
| `/customers`         | Customers with search, invoice counts and pages; add, edit, delete (when no invoices)            |

Creating and editing needs the API; in demo mode the list, search, filters and pages work on the demo data.

### Check a running API end to end

```bash
API_URL=http://localhost:4000 DEMO_PASSWORD='choose-a-password-1' node scripts/smoke-api.mjs
```

It signs in as the demo owner, registers a second business and checks that it sees none of the demo invoices, and checks roles, refresh-token rotation and logout. It then creates a customer and invoices in the database, edits, sends and cancels one, checks search and pages, and creates five invoices at once to check that their numbers never clash. CI runs it against PostgreSQL 17 on a freshly seeded database.

## Roadmap

| Day | Scope                                                                                                                             | State |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | Foundation: monorepo, shared rules, database (users, customers, invoices, items, payments), API, dashboard, Prettier, Swagger, CI | ✅    |
| 2   | Authentication: register, login, JWT access and refresh tokens, roles, per-business data isolation                                | ✅    |
| 3   | Customer and invoice create/edit, line items, invoice numbering, search, filters, pagination                                      | ✅    |
| 4   | PDF upload and auto-fill of invoice number, vendor, date, GST and amount                                                          |       |
| 5   | Payments (full and partial), history, email reminders for due and overdue invoices                                                |       |
| 6   | Monthly GST report (CGST/SGST/IGST) with Excel and PDF export                                                                     |       |
| 7   | Bank statement CSV import and reconciliation                                                                                      |       |
| 8   | Dashboard and analytics: cash flow, outstanding, top overdue customers                                                            |       |
| 9   | Testing and security: end-to-end tests, rate limiting, security headers, logging                                                  |       |
| 10  | Release: deployment guide, demo account, screenshots, v1.0.0                                                                      |       |

## License

[MIT](LICENSE) © 2026 Katrine Daniel
