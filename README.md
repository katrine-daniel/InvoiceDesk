# InvoiceDesk

Invoice tracking for small businesses in India. Upload bills, see what is paid, due or overdue, remind customers before they are late, and export a GST-ready report for your accountant.

> **Status:** feature-complete for the first release. Sign-in with roles, customers, invoices with GST, PDF bill upload, payments and reminders, the GST report with Excel and PDF export, bank statement matching and the dashboard are built and tested (unit, API-against-PostgreSQL and browser tests). Changes are listed in [CHANGELOG.md](CHANGELOG.md) and progress in [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

## Why

A shop, workshop or agency with a handful of people loses hours every week to invoices: bills arrive as WhatsApp photos, email PDFs and paper, nobody is sure which ones are paid, customers need chasing, and every month someone retypes it all into Excel for GST. InvoiceDesk keeps every invoice in one place and does that bookkeeping for you.

## What it does

| Feature             | Description                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| Invoice register    | Every invoice with its status: draft, due, partially paid, overdue, paid or cancelled             |
| GST invoices        | Items with discounts and 0–28% GST, split into CGST + SGST or IGST from the customer's state      |
| Bill upload         | Read the bill number, vendor, GSTIN, date, amounts and GST from a PDF, then check and save        |
| Payments            | Full and part payments with a running balance; status follows from the payments and the date      |
| Reminders           | Email reminders before and after the due date, each sent once even if runs overlap                |
| GST report          | Output tax on sales, input tax on bills and the net tax for any month or range, as Excel or PDF   |
| Bank reconciliation | Upload a bank statement CSV, get suggested invoices for money received, confirm to record payment |
| Dashboard           | Invoiced, collected, outstanding and overdue money, cash flow, expenses, top overdue customers    |
| Customer statements | A ledger per customer with opening and closing balance for any period, as a page or a PDF         |
| Credit notes        | Take part of a sent invoice back at its GST rates; lowers the balance, the GST report and ledger  |
| Quotations          | Priced offers with GST and a validity date, as a PDF; accept or decline, then convert to invoice  |
| Recurring invoices  | Weekly, monthly, quarterly or yearly drafts for a customer, previewed and never written twice     |
| Product catalogue   | Goods with HSN codes and services with SACs, a default price and GST rate, picked on invoices     |
| Expenses            | Rent, salaries, travel and other spending by category, with monthly totals on the dashboard       |
| Team                | Owner, accountant and viewer roles; every business sees only its own data                         |

Planned next: CSV import and export, global search, an audit log (see the roadmap below).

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

## Documentation

| Guide                                         | What is in it                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------ |
| [Architecture](docs/architecture.md)          | How the apps and packages fit together, a request step by step, the data model |
| [Environment variables](docs/environment.md)  | Every setting of the API, web app, seed and tests, with example files          |
| [Deploying on free plans](docs/deployment.md) | PostgreSQL on Neon, the API on Render and the web app on Vercel                |
| [Demo data](docs/demo-data.md)                | The web app's demo mode and the fictional business the seed creates            |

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

The seed creates the demo owner `owner@printnsign.example` with the password you pass in `DEMO_PASSWORD` (none is stored in the repository; without it the demo user cannot sign in). What it contains is described in [docs/demo-data.md](docs/demo-data.md).

#### API environment

`DATABASE_URL` and `JWT_SECRET` are required; everything else (port, CORS origin, token lifetimes, reminders and SMTP, rate limits, proxy, log level) has a default. Every variable of the API, the web app, the seed and the tests is listed in [docs/environment.md](docs/environment.md), with example files in `apps/api/.env.example` and `apps/web/.env.example`.

The API sets security headers on every response, rate-limits each client IP (in memory, per instance), answers every error as JSON (unexpected errors become a 500 with the request id, the details only go to the log) and logs one JSON line per request with its `X-Request-Id`.

#### Endpoints

Everything except health, sign-up, sign-in, refresh and logout needs `Authorization: Bearer <access token>`, and only ever returns the signed-in user's business.

| Endpoint                                       | Who               | Does                                                                                                              |
| ---------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                              | anyone            | `{ "status": "ok" }`                                                                                              |
| `POST /api/auth/register`                      | anyone            | Creates a business and its owner; returns `{ user, business, tokens }`                                            |
| `POST /api/auth/login`                         | anyone            | Email and password; returns `{ user, business, tokens }`                                                          |
| `POST /api/auth/refresh`                       | anyone            | Swaps a refresh token for a new pair. Each refresh token works once                                               |
| `POST /api/auth/logout`                        | anyone            | Revokes a refresh token                                                                                           |
| `GET /api/auth/me`                             | signed in         | The user and their business                                                                                       |
| `GET /api/business`                            | signed in         | Business profile: name, GSTIN, state code                                                                         |
| `PATCH /api/business`                          | owner             | Change the business profile                                                                                       |
| `GET /api/users`                               | owner             | Everyone who can sign in to the business                                                                          |
| `POST /api/users`                              | owner             | Add an owner, accountant or viewer with a first password                                                          |
| `GET /api/customers`                           | signed in         | Customers by name, with `search`, `page`, `pageSize` and each one's `invoiceCount`                                |
| `GET /api/customers/:id`                       | signed in         | One customer                                                                                                      |
| `POST /api/customers`                          | owner, accountant | Add a customer (name, state code, optional GSTIN, email, phone, address)                                          |
| `PATCH /api/customers/:id`                     | owner, accountant | Change a customer; `null` clears an optional field                                                                |
| `DELETE /api/customers/:id`                    | owner, accountant | Delete a customer without invoices (409 otherwise)                                                                |
| `GET /api/customers/:id/statement`             | signed in         | Ledger for `from`/`to` (default: financial year so far): opening balance, invoices and payments, closing balance  |
| `GET /api/customers/:id/statement/pdf`         | signed in         | The same statement as a printable A4 PDF                                                                          |
| `GET /api/invoices`                            | signed in         | Invoices with status, GST totals, balance due and days overdue (see below)                                        |
| `GET /api/invoices/summary`                    | signed in         | Outstanding, overdue and collected amounts (in paise) and a count per status                                      |
| `GET /api/invoices/:id`                        | signed in         | One invoice with customer, items (each with its tax), payments and totals                                         |
| `POST /api/invoices`                           | owner, accountant | Create a draft: `customerId`, `issueDate`, `dueDate`, `notes`, `items[]`                                          |
| `PATCH /api/invoices/:id`                      | owner, accountant | Change a draft; `items` replaces every item                                                                       |
| `POST /api/invoices/:id/send`                  | owner, accountant | Draft → sent                                                                                                      |
| `POST /api/invoices/:id/cancel`                | owner, accountant | Draft or sent → cancelled (not when payments or credit notes are recorded)                                        |
| `DELETE /api/invoices/:id`                     | owner, accountant | Delete a draft                                                                                                    |
| `GET /api/invoices/:id/payments`               | signed in         | Payment history, oldest first, with the balance after each payment                                                |
| `POST /api/invoices/:id/payments`              | owner, accountant | Record a full or part payment: `date`, `amount` (paise), `method`, `reference`, `notes`                           |
| `DELETE /api/invoices/:id/payments/:paymentId` | owner             | Remove a payment recorded by mistake                                                                              |
| `GET /api/invoices/:id/credit-notes`           | signed in         | Credit notes of the invoice with the GST on each line, the credited amount and the balance due                    |
| `POST /api/invoices/:id/credit-notes`          | owner, accountant | Issue a credit note: `date`, `reason`, `items` of `description`, `amount` (paise, before GST) and `gstRate`       |
| `GET /api/quotations`                          | signed in         | Quotations, newest first, with `status` (draft, sent, expired, accepted, declined, converted), `search`, pages    |
| `GET /api/quotations/:id`                      | signed in         | One quotation with its customer, items with tax, totals and the invoice it became                                 |
| `GET /api/quotations/:id/pdf`                  | signed in         | The quotation as a printable A4 PDF                                                                               |
| `POST /api/quotations`                         | owner, accountant | New draft: `customerId`, `issueDate`, `validUntil`, `notes`, `items` as on an invoice                             |
| `PATCH /api/quotations/:id`                    | owner, accountant | Change a draft; `items` replaces every item                                                                       |
| `POST /api/quotations/:id/send`                | owner, accountant | Draft → sent                                                                                                      |
| `POST /api/quotations/:id/accept`              | owner, accountant | Sent → accepted (not once expired)                                                                                |
| `POST /api/quotations/:id/decline`             | owner, accountant | Sent → declined                                                                                                   |
| `POST /api/quotations/:id/convert`             | owner, accountant | Sent or accepted → converted; returns `{ invoiceId }` of a new draft invoice with the same items                  |
| `DELETE /api/quotations/:id`                   | owner, accountant | Delete a draft                                                                                                    |
| `GET /api/recurring-invoices`                  | signed in         | Schedules, active first, with `status` (active, paused, finished), `search` by customer, pages                    |
| `GET /api/recurring-invoices/:id`              | signed in         | One schedule with items, totals, the next six invoices and the invoices it wrote                                  |
| `POST /api/recurring-invoices`                 | owner, accountant | New schedule: `customerId`, `frequency`, `startDate`, `endDate`, `dueInDays`, `notes`, `items`                    |
| `PATCH /api/recurring-invoices/:id`            | owner, accountant | Change a schedule; dates that already have an invoice are not written again                                       |
| `POST /api/recurring-invoices/:id/pause`       | owner, accountant | Pause a schedule                                                                                                  |
| `POST /api/recurring-invoices/:id/resume`      | owner, accountant | Resume from today; dates missed while paused are skipped                                                          |
| `POST /api/recurring-invoices/:id/generate`    | owner, accountant | Write the drafts this schedule owes by today; returns `{ invoiceIds }`                                            |
| `POST /api/recurring-invoices/generate`        | owner, accountant | Write the drafts every active schedule owes by today                                                              |
| `DELETE /api/recurring-invoices/:id`           | owner, accountant | Delete a schedule; the invoices it wrote stay                                                                     |
| `GET /api/products`                            | signed in         | Catalogue by name, with `search` (name or HSN/SAC), `kind` (goods, service), pages of up to 200                   |
| `GET /api/products/:id`                        | signed in         | One product or service                                                                                            |
| `POST /api/products`                           | owner, accountant | Add one: `name` (unique), `kind`, `code` (HSN or SAC), `unit`, `unitPrice` (paise), `gstRate`                     |
| `PATCH /api/products/:id`                      | owner, accountant | Change one; `null` clears the code or unit. Invoices already written keep their items                             |
| `DELETE /api/products/:id`                     | owner, accountant | Delete one; invoices keep their items                                                                             |
| `GET /api/expenses`                            | signed in         | Newest first, with `from`, `to`, `category`, `search`, pages; `amount` and `byCategory` of all matches            |
| `GET /api/expenses/:id`                        | signed in         | One expense                                                                                                       |
| `POST /api/expenses`                           | owner, accountant | Record one: `date` (not in the future), `category`, `amount` (paise), `method`, `payee`, `description`            |
| `PATCH /api/expenses/:id`                      | owner, accountant | Change one; `null` clears the payee or description                                                                |
| `DELETE /api/expenses/:id`                     | owner, accountant | Delete one                                                                                                        |
| `GET /api/reminders`                           | signed in         | Reminder emails sent, failed or being sent, with `invoiceId`, `status`, pages                                     |
| `GET /api/reminders/preview`                   | signed in         | Which reminders today's run would send and which it would skip (and why)                                          |
| `POST /api/reminders/run`                      | owner, accountant | Send today's due reminders now                                                                                    |
| `GET /api/bills`                               | signed in         | Vendor bills, newest first, with `status` (`needs_review`, `saved`), `search`, pages                              |
| `POST /api/bills/upload`                       | owner, accountant | Upload a PDF (multipart field `file`, up to 5 MB); returns the bill and `extraction`                              |
| `GET /api/bills/:id`                           | signed in         | One bill with what extraction found (`missing` fields, `warnings`)                                                |
| `GET /api/bills/:id/document`                  | signed in         | The uploaded PDF                                                                                                  |
| `PUT /api/bills/:id`                           | owner, accountant | Save the checked details (amounts in paise); marks the bill `saved`                                               |
| `DELETE /api/bills/:id`                        | owner, accountant | Delete a bill and its PDF                                                                                         |
| `GET /api/reports/gst`                         | signed in         | GST report: `month=YYYY-MM` or `from`/`to`, optional sales `status`; sales, purchases and net tax                 |
| `GET /api/reports/gst/xlsx`                    | signed in         | The same report as an Excel workbook (summary, sales and purchases sheets)                                        |
| `GET /api/reports/gst/pdf`                     | signed in         | The same report as a printable A4 PDF                                                                             |
| `POST /api/bank/imports/preview`               | owner, accountant | Check a bank statement CSV (multipart `file`) without storing it; row errors and duplicates                       |
| `POST /api/bank/imports`                       | owner, accountant | Store the new lines of a statement; a file with any invalid row is refused as a whole                             |
| `GET /api/bank/imports`                        | signed in         | The last 100 statement uploads                                                                                    |
| `GET /api/bank/transactions`                   | signed in         | Stored bank lines, newest first, optionally `from`/`to`                                                           |
| `GET /api/bank/transactions/unmatched`         | signed in         | Money received not yet matched, each with suggested invoices and the reasons                                      |
| `POST /api/bank/transactions/:id/match`        | owner, accountant | `{ invoiceId }`: records a bank transfer payment for the line and links it                                        |
| `DELETE /api/bank/transactions/:id/match`      | owner, accountant | Undo a match and remove the payment it recorded                                                                   |
| `GET /api/analytics`                           | signed in         | Dashboard numbers for `from`/`to` (up to a year): revenue, outstanding, overdue, cash flow, expenses, top overdue |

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

#### How quotations work

- A quotation (`QUO-0001` onwards, numbered per business) has the same items, discounts and GST as an invoice, and a date it is valid until. It is a draft while it can be edited, then sent; a sent quotation shows as **expired** after its last valid day.
- The customer's answer is recorded as accepted or declined. An expired quotation can be declined but not accepted or converted.
- **Convert** turns a sent or accepted quotation into a draft invoice with the same customer, items and notes, dated today and due in 15 days; the place of supply is worked out again. It happens in one transaction and only once, so a quotation never makes two invoices.

#### How recurring invoices work

- A schedule repeats every week, month, quarter or year from its start date, until an optional last date. Dates are always counted from the start, so a schedule started on 31 January runs on 28 February and then 31 March.
- Each date becomes one **draft** invoice with the schedule's customer, items and notes, dated that day and due `dueInDays` later (15 by default); the place of supply is worked out again each time. Drafts are checked and sent like any other invoice.
- The daily jobs write the drafts that are due (when `REMINDERS_ENABLED=true`), and the **Write due drafts** buttons do the same at any time. A run moves the schedule's next date in the same transaction that writes the drafts, and each invoice carries its schedule date under a unique index, so overlapping runs never write a date twice. A schedule that fell behind catches up at most 12 dates per run.
- Pausing stops the drafts; resuming starts from today and skips the dates missed in between. Editing a schedule applies to the next dates only. Deleting a schedule keeps the invoices it wrote.

#### How payments and reminders work

- A payment can be recorded only on a **sent** invoice, dated between the invoice date and today, and for no more than the balance due (overpayments are refused; refunds are out of scope). Methods: cash, UPI, bank transfer, cheque, card, other.
- The invoice row is **locked** while a payment or credit note is checked and inserted, so two recorded at the same moment can never take the balance below zero.
- A **credit note** (`CN-0001` onwards, numbered per business) takes part of a sent invoice back: each line is a taxable amount at one of the invoice's GST rates, with GST added as on the invoice. No rate can be credited beyond the invoice's taxable value at that rate (earlier notes included), and the whole note can be no more than the balance due. Credit notes cannot be edited or deleted; an invoice with one cannot be cancelled.
- Credit notes come off the balance due, the dashboard's outstanding amount and the customer statement, and they reduce the output tax of the month they are dated in: the GST report lists them apart from sales, in Excel and PDF too.
- Payment status is never stored: partially paid, paid, due and overdue follow from the payments and the date, so they change the moment a payment is recorded or removed. An invoice with payments cannot be cancelled.
- **Reminders** go to customers with an email address 3 days before the due date, on the due date, and 1, 7, 15 and 30 days after it, then every 30 days while unpaid. If the job misses days, only the latest step is sent, not every missed one.
- Each reminder is a row with a unique (invoice, step) key that is **claimed before the email is sent**, so overlapping runs (a manual run during the daily one, two API instances, a restart) never send the same reminder twice. A failed send is marked `failed` with the reason and tried again on the next run.
- With `REMINDERS_ENABLED=true` the API checks every 10 minutes and runs the daily jobs once a day from `REMINDER_HOUR` (India time): the drafts recurring invoices owe, reminders for every business, and removal of expired refresh tokens.
- Without `SMTP_HOST`, emails are written to the API log, which is the default for local development. Any SMTP server works, including a free test inbox such as [Ethereal](https://ethereal.email) or a local [Mailpit](https://mailpit.axllent.org); no paid service is needed.

#### How the GST report works

- **Output tax** comes from sent invoices dated in the period (by invoice date); drafts and cancelled invoices carry no GST. **Input tax** comes from bills saved in the period (by bill date); bills still waiting for review are left out. The net tax is output minus input, per CGST, SGST and IGST.
- Sales are also grouped by GST rate, and the `status` filter (for example only `paid`) narrows the sales side.
- The Excel and PDF files are written by the API itself, with no extra library: a minimal workbook zipped with Node's `zlib`, and plain A4 PDF pages.

#### How bank matching works

- A statement is a CSV of up to 2 MB and 5,000 rows. The header row is found in the first 20 rows (date, description or narration, amount with Cr/Dr, or separate withdrawal and deposit columns, optional reference), and dates are read day first (`05/12/2026`, `05-Dec-2026`) and amounts with lakh grouping, `₹`, brackets or Cr/Dr (`1,25,000.50`, `(500.00)`, `500 Dr`).
- The preview lists every row error; an import with any invalid row is refused as a whole, so a statement is never half stored. Each line gets a fingerprint, so uploading the same or an overlapping statement skips lines already stored while two genuine identical payments stay two lines.
- For each line of money received, open invoices are suggested by points: the invoice number in the line, an amount equal to the balance due (or a part of it), the customer's name in the description and a date near the due date. Nothing is matched automatically.
- Confirming a match records a bank transfer payment with the line's date, amount and reference, with the line and the invoice locked, so a line can only pay one invoice once. Undoing it removes that payment.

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

| Page                       | What it does                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                        | Summary cards, search by number or customer, invoice-date range, status tabs, paged invoice list                                                                                                                            |
| `/invoices/new`            | New draft: customer, dates, any number of items with discounts, live CGST/SGST or IGST totals                                                                                                                               |
| `/invoices/:id`            | The invoice with every item's tax; edit, send, cancel or delete depending on its state; payment history with the running balance, a form to record a payment, credit notes with a form to issue one, and the reminders sent |
| `/invoices/:id/edit`       | Change a draft                                                                                                                                                                                                              |
| `/customers`               | Customers with search, invoice counts and pages; add (`/customers/new`), edit, delete (when no invoices)                                                                                                                    |
| `/customers/:id/statement` | The customer's statement for a date range: opening and closing balance, every invoice and payment with the running balance, PDF download                                                                                    |
| `/bills`                   | Vendor bills with status tabs (needs review, saved), search and pages                                                                                                                                                       |
| `/bills/upload`            | Upload a PDF bill (checked for type and size before sending)                                                                                                                                                                |
| `/bills/:id`               | Review: the extracted details next to the PDF, missing fields marked; correct and save, or delete                                                                                                                           |
| `/reminders`               | Which reminders are due today (and which are skipped and why), a button to send them now, and every reminder sent                                                                                                           |
| `/dashboard`               | Totals, monthly cash flow (money out is bills and expenses), top overdue customers, expenses per month with the largest categories, and recent activity, with a date filter                                                 |
| `/quotations`              | Quotations with status tabs and search; new, edit, and a page per quotation with send, accept, decline, convert to invoice and PDF download                                                                                 |
| `/recurring`               | Recurring invoice schedules with status tabs and search, a button to write due drafts; new and edit with a preview of the first dates, and a page per schedule with pause, resume, the coming invoices and those written    |
| `/products`                | The product and service catalogue with search and kind tabs; add and edit with HSN/SAC checks. The invoice, quotation and recurring forms have an “Add from catalogue” picker                                               |
| `/expenses`                | A month's expenses (or all) with the total, the largest categories, category tabs and search; record, edit and delete                                                                                                       |
| `/reports`                 | GST report for a month or range with a sales status filter; download as Excel or PDF                                                                                                                                        |
| `/bank`                    | Upload a bank statement CSV, confirm suggested invoices for money received, undo recent matches                                                                                                                             |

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
| 10  | Release: environment and deployment guides, demo data, architecture, README and changelog                                         | ✅    |

After the first release:

| Step | Scope                                                                                     |
| ---- | ----------------------------------------------------------------------------------------- |
| 11   | Customer statements with PDF, credit notes, quotations that convert to invoices           |
| 12   | Recurring invoices, a product and service catalogue with HSN/SAC, expenses                |
| 13   | CSV import of customers and products, CSV/Excel export, global search                     |
| 14   | Audit log, roles enforced in every screen, business settings (number format, bank on PDF) |
| 15   | Accessibility pass, performance (indexes, pagination), more end-to-end tests              |

## License

[MIT](LICENSE) © 2026 Katrine Daniel
