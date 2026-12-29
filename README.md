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
e2e               End-to-end tests of the web app and API in a browser (Playwright)
scripts           End-to-end check of a running API (used by CI) and a sample bill PDF generator
```

### Rules in `@invoicedesk/shared`

- **Money is stored in paise** (whole numbers), so totals never pick up floating-point errors.
- **GST per item**: an item's discount comes off before tax; intra-state supplies split tax into CGST and SGST (the odd paisa goes to SGST so the two always add up); inter-state supplies charge IGST. Which one applies follows from the customer's state code compared with the business's.
- **Invoice life**: a _draft_ can be edited or deleted; once _sent_ it is final and owed; a draft or a sent invoice without payments can be _cancelled_. Numbers are the business's prefix and a running number (`INV-0001`), given in the same transaction as the insert so two invoices never share one.
- **Payment status is derived, not stored**: a sent invoice is _paid_ once settled, _overdue_ once its due date has passed with money owed, otherwise _partially paid_ or _due_. Drafts and cancelled invoices keep their own state.
- **Dates are calendar dates** (`YYYY-MM-DD`), and "today" is read in Indian time, so an invoice does not turn overdue at 5:30 am.
- **Vendor bill extraction** works on the text of a PDF: the bill number (`Invoice No`, `Bill #`), the vendor (a `Sold by:` label or the first line), the vendor GSTIN (the first GSTIN that is not the business's own), the bill date (a labelled date, never the due date; day-first as Indian bills write it), the taxable value, CGST, SGST/UTGST, IGST and the total. Anything not found is left empty and listed, and amounts that do not add up are flagged rather than "fixed".

## Getting started

Requires Node.js 22.12 or later (the API loads the ES-module PDF reader with `require`, which older versions cannot do).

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

| Variable                     | Required | Default                                         | Meaning                                                          |
| ---------------------------- | -------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`               | yes      |                                                 | PostgreSQL connection string                                     |
| `JWT_SECRET`                 | yes      |                                                 | Random string of 32+ characters that signs access tokens         |
| `PORT`                       | no       | `4000`                                          | Port to listen on                                                |
| `WEB_ORIGIN`                 | no       | `http://localhost:3000`                         | Origin allowed by CORS                                           |
| `ACCESS_TOKEN_TTL_SECONDS`   | no       | `900` (15 minutes)                              | Access token lifetime                                            |
| `REFRESH_TOKEN_TTL_DAYS`     | no       | `30`                                            | Refresh token lifetime                                           |
| `BCRYPT_ROUNDS`              | no       | `12`                                            | Password hashing cost (4–15)                                     |
| `REMINDERS_ENABLED`          | no       | `false`                                         | `true` runs the daily reminder and clean-up jobs                 |
| `REMINDER_HOUR`              | no       | `9`                                             | Hour of the day in India (0–23) the daily jobs start             |
| `SMTP_HOST`                  | no       |                                                 | SMTP server for reminder emails; unset = write to the log        |
| `SMTP_PORT`                  | no       | `587`                                           | SMTP port                                                        |
| `SMTP_SECURE`                | no       | `false`                                         | `true` for TLS from the start (port 465)                         |
| `SMTP_USER`, `SMTP_PASSWORD` | no       |                                                 | SMTP sign-in, when the server needs one                          |
| `MAIL_FROM`                  | no       | `InvoiceDesk <reminders@invoicedesk.localhost>` | Sender of reminder emails                                        |
| `RATE_LIMIT_ENABLED`         | no       | `true`                                          | `false` turns rate limiting off                                  |
| `RATE_LIMIT_WINDOW_SECONDS`  | no       | `60`                                            | Length of a rate-limit window                                    |
| `RATE_LIMIT_MAX`             | no       | `300`                                           | Requests per window per client IP                                |
| `RATE_LIMIT_AUTH_MAX`        | no       | `10`                                            | Sign-in, sign-up and refresh attempts per window per IP          |
| `TRUST_PROXY`                | no       |                                                 | Number of proxies in front of the API, so limits use the real IP |
| `LOG_LEVEL`                  | no       | `log`                                           | Lowest log level: verbose, debug, log, warn, error or fatal      |

The API sets security headers on every response, rate-limits each client IP (in memory, per instance), answers every error as JSON (unexpected errors become a 500 with the request id, the details only go to the log) and logs one JSON line per request with its `X-Request-Id`.

#### Endpoints

Everything except health, sign-up, sign-in, refresh and logout needs `Authorization: Bearer <access token>`, and only ever returns the signed-in user's business.

| Endpoint                                       | Who               | Does                                                                                    |
| ---------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| `GET /api/health`                              | anyone            | `{ "status": "ok" }`                                                                    |
| `POST /api/auth/register`                      | anyone            | Creates a business and its owner; returns `{ user, business, tokens }`                  |
| `POST /api/auth/login`                         | anyone            | Email and password; returns `{ user, business, tokens }`                                |
| `POST /api/auth/refresh`                       | anyone            | Swaps a refresh token for a new pair. Each refresh token works once                     |
| `POST /api/auth/logout`                        | anyone            | Revokes a refresh token                                                                 |
| `GET /api/auth/me`                             | signed in         | The user and their business                                                             |
| `GET /api/business`                            | signed in         | Business profile: name, GSTIN, state code                                               |
| `PATCH /api/business`                          | owner             | Change the business profile                                                             |
| `GET /api/users`                               | owner             | Everyone who can sign in to the business                                                |
| `POST /api/users`                              | owner             | Add an owner, accountant or viewer with a first password                                |
| `GET /api/customers`                           | signed in         | Customers by name, with `search`, `page`, `pageSize` and each one's `invoiceCount`      |
| `GET /api/customers/:id`                       | signed in         | One customer                                                                            |
| `POST /api/customers`                          | owner, accountant | Add a customer (name, state code, optional GSTIN, email, phone, address)                |
| `PATCH /api/customers/:id`                     | owner, accountant | Change a customer; `null` clears an optional field                                      |
| `DELETE /api/customers/:id`                    | owner, accountant | Delete a customer without invoices (409 otherwise)                                      |
| `GET /api/invoices`                            | signed in         | Invoices with status, GST totals, balance due and days overdue (see below)              |
| `GET /api/invoices/summary`                    | signed in         | Outstanding, overdue and collected amounts (in paise) and a count per status            |
| `GET /api/invoices/:id`                        | signed in         | One invoice with customer, items (each with its tax), payments and totals               |
| `POST /api/invoices`                           | owner, accountant | Create a draft: `customerId`, `issueDate`, `dueDate`, `notes`, `items[]`                |
| `PATCH /api/invoices/:id`                      | owner, accountant | Change a draft; `items` replaces every item                                             |
| `POST /api/invoices/:id/send`                  | owner, accountant | Draft → sent                                                                            |
| `POST /api/invoices/:id/cancel`                | owner, accountant | Draft or sent → cancelled (not when payments are recorded)                              |
| `DELETE /api/invoices/:id`                     | owner, accountant | Delete a draft                                                                          |
| `GET /api/invoices/:id/payments`               | signed in         | Payment history, oldest first, with the balance after each payment                      |
| `POST /api/invoices/:id/payments`              | owner, accountant | Record a full or part payment: `date`, `amount` (paise), `method`, `reference`, `notes` |
| `DELETE /api/invoices/:id/payments/:paymentId` | owner             | Remove a payment recorded by mistake                                                    |
| `GET /api/reminders`                           | signed in         | Reminder emails sent, failed or being sent, with `invoiceId`, `status`, pages           |
| `GET /api/reminders/preview`                   | signed in         | Which reminders today's run would send and which it would skip (and why)                |
| `POST /api/reminders/run`                      | owner, accountant | Send today's due reminders now                                                          |
| `GET /api/bills`                               | signed in         | Vendor bills, newest first, with `status` (`needs_review`, `saved`), `search`, pages    |
| `POST /api/bills/upload`                       | owner, accountant | Upload a PDF (multipart field `file`, up to 5 MB); returns the bill and `extraction`    |
| `GET /api/bills/:id`                           | signed in         | One bill with what extraction found (`missing` fields, `warnings`)                      |
| `GET /api/bills/:id/document`                  | signed in         | The uploaded PDF                                                                        |
| `PUT /api/bills/:id`                           | owner, accountant | Save the checked details (amounts in paise); marks the bill `saved`                     |
| `DELETE /api/bills/:id`                        | owner, accountant | Delete a bill and its PDF                                                               |

`GET /api/invoices` takes `status` (`overdue`, `due`, `partially_paid`, `paid`, `draft`, `cancelled`), `search` (invoice number or customer name), `customerId`, `from`/`to` (invoice date), `sort` (`issueDate`, `dueDate`, `number`, `total`), `order` (`asc`/`desc`), `page` and `pageSize` (up to 100), and answers `{ data, page, pageSize, total, totalPages }`. An item is `{ description, quantity, unitPrice, gstRate, discount }` with prices and discounts in paise, up to three decimals of quantity, and GST 0, 5, 12, 18 or 28%. The owner sets the invoice number prefix with `PATCH /api/business { "invoicePrefix": "PNS" }`.

The invoice read endpoints take an optional `today=YYYY-MM-DD` for working out due and overdue; by default it is today's date in India.

Interactive API docs (Swagger UI) are at http://localhost:4000/docs, and the OpenAPI JSON at `/docs-json`. Use **Authorize** with an access token from `POST /api/auth/login`.

#### How bill upload works

- The file must be a PDF of at most 5 MB and 20 pages. The size limit stops the upload as soon as it is passed, the file is held in memory only, and the **bytes are checked** (`%PDF-`), not just the name or the claimed type (415 otherwise).
- The text is read with pdf.js (through `unpdf`, no native code) with font `eval` and font loading switched off, and a 15-second limit. Damaged files, password-protected files and files with too many pages are refused with 422 and a `reason` (`unreadable`, `encrypted`, `too_many_pages`, `timeout`).
- A PDF without text (a scan or photo) is still stored, with every field to fill in by hand. Reading images (OCR) is a planned enhancement.
- The same file cannot be uploaded twice by one business (SHA-256, 409 with the existing `billId`), and one vendor's bill number can only be saved once.
- The bill is stored as `needs_review` until a user checks the details and saves it. Totals may differ from taxable value plus GST by up to ₹1 of rounding; CGST and SGST must be equal, and a bill has either IGST or CGST + SGST.
- PDFs are stored in PostgreSQL (`BillDocument`, apart from the bill rows) and served back with `Content-Type: application/pdf` and `nosniff`. To try it, `node scripts/sample-bill.mjs` writes a fictional bill PDF.

#### How payments and reminders work

- A payment can be recorded only on a **sent** invoice, dated between the invoice date and today, and for no more than the balance due (overpayments are refused; refunds and credit notes are out of scope). Methods: cash, UPI, bank transfer, cheque, card, other.
- The invoice row is **locked** while a payment is checked and inserted, so two payments recorded at the same moment can never take the balance below zero.
- Payment status is never stored: partially paid, paid, due and overdue follow from the payments and the date, so they change the moment a payment is recorded or removed. An invoice with payments cannot be cancelled.
- **Reminders** go to customers with an email address 3 days before the due date, on the due date, and 1, 7, 15 and 30 days after it, then every 30 days while unpaid. If the job misses days, only the latest step is sent, not every missed one.
- Each reminder is a row with a unique (invoice, step) key that is **claimed before the email is sent**, so overlapping runs (a manual run during the daily one, two API instances, a restart) never send the same reminder twice. A failed send is marked `failed` with the reason and tried again on the next run.
- With `REMINDERS_ENABLED=true` the API checks every 10 minutes and runs the daily jobs once a day from `REMINDER_HOUR` (India time): reminders for every business, and removal of expired refresh tokens.
- Without `SMTP_HOST`, emails are written to the API log, which is the default for local development. Any SMTP server works, including a free test inbox such as [Ethereal](https://ethereal.email) or a local [Mailpit](https://mailpit.axllent.org); no paid service is needed.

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

| Page                 | What it does                                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                  | Summary cards, search by number or customer, invoice-date range, status tabs, paged invoice list                                                                                     |
| `/invoices/new`      | New draft: customer, dates, any number of items with discounts, live CGST/SGST or IGST totals                                                                                        |
| `/invoices/:id`      | The invoice with every item's tax; edit, send, cancel or delete depending on its state; payment history with the running balance, a form to record a payment, and the reminders sent |
| `/invoices/:id/edit` | Change a draft                                                                                                                                                                       |
| `/customers`         | Customers with search, invoice counts and pages; add, edit, delete (when no invoices)                                                                                                |
| `/bills`             | Vendor bills with status tabs (needs review, saved), search and pages                                                                                                                |
| `/bills/upload`      | Upload a PDF bill (checked for type and size before sending)                                                                                                                         |
| `/bills/:id`         | Review: the extracted details next to the PDF, missing fields marked; correct and save, or delete                                                                                    |
| `/reminders`         | Which reminders are due today (and which are skipped and why), a button to send them now, and every reminder sent                                                                    |

Creating and editing needs the API; in demo mode the list, search, filters and pages work on the demo data.

### Check a running API end to end

```bash
API_URL=http://localhost:4000 DEMO_PASSWORD='choose-a-password-1' node scripts/smoke-api.mjs
```

It signs in as the demo owner, registers a second business and checks that it sees none of the demo invoices, and checks roles, refresh-token rotation and logout. It then creates a customer and invoices in the database, edits, sends and cancels one, checks search and pages, creates five invoices at once to check that their numbers never clash, uploads, reads, saves, downloads and deletes a PDF bill, records part and full payments (including two at the same moment, of which only one may succeed), and runs the reminders twice to check that each email goes out once. CI runs it against PostgreSQL 17 on a freshly seeded database.

### Run the end-to-end tests

The Playwright tests start the built API and web app on ports 4100 and 3100, register a fresh business for each test in a real browser and walk through the main flows: register, sign out and in, the sign-in redirect, a wrong password, and creating a customer and an invoice, sending it, recording the payment, and finding it on the invoice list, the dashboard and the GST report (with an Excel download). The sign-up and sign-in test also runs at a phone screen size.

```bash
npm run build
npm run migrate:deploy -w @invoicedesk/db         # DATABASE_URL must point to a PostgreSQL database
npm run install-browser -w @invoicedesk/e2e       # once: downloads Chromium
JWT_SECRET="$(openssl rand -hex 32)" npm run test:e2e
```

Set `E2E_REUSE_SERVERS=1` to use an API and web app you already started (`E2E_API_PORT`, `E2E_WEB_PORT`). CI runs them against PostgreSQL 17 and keeps the HTML report when a test fails.

## Roadmap

| Day | Scope                                                                                                                             | State |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | Foundation: monorepo, shared rules, database (users, customers, invoices, items, payments), API, dashboard, Prettier, Swagger, CI | ✅    |
| 2   | Authentication: register, login, JWT access and refresh tokens, roles, per-business data isolation                                | ✅    |
| 3   | Customer and invoice create/edit, line items, invoice numbering, search, filters, pagination                                      | ✅    |
| 4   | PDF upload and auto-fill of invoice number, vendor, date, GST and amount                                                          | ✅    |
| 5   | Payments (full and partial), history, email reminders for due and overdue invoices                                                | ✅    |
| 6   | Monthly GST report (CGST/SGST/IGST) with Excel and PDF export                                                                     | ✅    |
| 7   | Bank statement CSV import and reconciliation                                                                                      | ✅    |
| 8   | Dashboard and analytics: cash flow, outstanding, top overdue customers                                                            | ✅    |
| 9   | Testing and security: end-to-end tests, rate limiting, security headers, logging                                                  | ✅    |
| 10  | Release: deployment guide, demo account, screenshots, v1.0.0                                                                      |       |

## License

[MIT](LICENSE) © 2026 Katrine Daniel
