# Development log

One entry per roadmap day. The roadmap is in the [README](README.md#roadmap).

## Day 1 — Foundation ✅

**Dates:** 2026-12-10 to 2026-12-14

### Built

- npm workspaces monorepo (TypeScript, Node 20+, CI on Node 22).
- `packages/shared` (`@invoicedesk/shared`, renamed from `packages/core`): invoice rules with no I/O. Money in paise, GST per line (CGST + SGST within a state, IGST across states), derived payment status (draft, cancelled, paid, partially paid, due, overdue), dashboard summary and the invoice view used by the API and the web app.
- `packages/db` (`@invoicedesk/db`): Prisma 7 + PostgreSQL. Models `Business`, `User`, `Customer`, `Invoice`, `InvoiceItem`, `Payment`. Fictional demo seed ("Print N Sign Studio (demo)") with invoices in every status and one demo user.
- `apps/api` (`@invoicedesk/api`): NestJS 11. `GET /api/health`, `GET /api/invoices?status=&today=`, `GET /api/invoices/summary`. Swagger UI at `/docs`, OpenAPI JSON at `/docs-json`.
- `apps/web` (`@invoicedesk/web`): Next.js 16 + Tailwind 4 dashboard with summary cards, status tabs and the invoice table; falls back to clearly labelled demo data without `INVOICEDESK_API_URL`.
- Project renamed from Hisaab to InvoiceDesk (packages, README, titles, env var).
- Prettier (`npm run format`, `npm run format:check`) with a CI check; `.gitattributes` keeps LF line endings on every OS.
- CI: job `verify` (install, production audit, format check, build, lint, typecheck, test) and job `database` (PostgreSQL 17, migrations, seed, start the API, check `/docs-json` and exact status counts).

### Database

- `20261210000000_init`: businesses, customers, invoices, invoice lines, payments.
- `20261214000000_users_and_invoice_items`: renames `InvoiceLine` to `InvoiceItem` in place (rows, keys and indexes kept), adds the `UserRole` enum (`owner`, `accountant`, `viewer`) and the `User` table (unique e-mail, optional password hash, belongs to a business).
- Checked against a local PostgreSQL-compatible server: existing invoice lines survive the rename, and `prisma migrate diff` reports no drift between the migrations and the schema.

### Tests

33 tests (31 before today, plus 2 for the Swagger docs): shared rules 18, db mapping 3, API 7 (invoices 5, docs 2), web data 5. All pass; lint, typecheck, format check, build and production audit are clean.

### Open issues

- The shared rules still call invoice rows `lines`; only the database model is `InvoiceItem`. Renaming the shared type can happen with invoice editing (day 3).
- `User.passwordHash` is empty for now; registration, login and roles are day 2.
- The API reads every business's invoices; per-business isolation comes with authentication (day 2).

## Day 2 — Authentication ✅

**Date:** 2026-12-15

### Built

- **Shared validation** (`packages/shared/src/auth.ts`): zod schemas for sign-up, sign-in, refresh/logout, business profile changes and new users, used by both the API and the web app. Email is trimmed and lower-cased; passwords need 8–72 bytes (bcrypt's limit) with a letter and a digit; GST state codes (01–38, 97) and GSTIN layout are checked, and a GSTIN must start with its state code. Unknown fields (for example a `role` on sign-up) are refused. Also the `UserRole`, `AuthUser`, `BusinessProfile`, `AuthTokens` and `AuthSession` types.
- **API auth module** (`apps/api/src/auth`):
  - `POST /api/auth/register` creates the business and its owner in one transaction and signs in; `POST /api/auth/login`; `POST /api/auth/refresh`; `POST /api/auth/logout`; `GET /api/auth/me`.
  - bcrypt password hashing (cost 12, configurable). Unknown email and wrong password give the same message and the same timing (a dummy hash is compared).
  - Access tokens: HS256 JWT, 15 minutes, issuer and audience checked, algorithm pinned. `JWT_SECRET` (32+ characters) is required at start-up.
  - Refresh tokens: 256-bit random, stored only as SHA-256 hashes, 30 days, rotated on every use. Reusing a used token revokes the whole token family; a conditional update makes concurrent refreshes with one token fail safely.
  - One global guard: every route needs a bearer token unless marked `@Public()`; it reloads the user on each request and enforces `@Roles()`.
- **Roles**: `owner`, `accountant`, `viewer`. `PATCH /api/business` and `/api/users` are owner-only; everyone in the business can read.
- **Business profile** (`GET`/`PATCH /api/business`) and **team members** (`GET`/`POST /api/users`).
- **Business-level data isolation**: invoice queries now take the business id from the signed-in user (`listInvoices(businessId)`); there is no way to pass another business's id.
- **Swagger**: bearer auth scheme, request bodies generated from the shared zod schemas, version 0.2.0.
- **Web app**: `/login` and `/register` pages (server actions, shared validation, field errors, pending state), tokens in httpOnly `SameSite=Lax` cookies (`Secure` in production), `/auth/refresh` route that renews an expired access token and returns to the page, sign-out button, and safe `next` redirects (no other origins). Demo mode without `INVOICEDESK_API_URL` is unchanged.
- **Seed**: the demo owner gets a password only from `DEMO_PASSWORD`; no password is stored in the repository.
- **CI**: the database job generates a throwaway JWT secret and demo password, seeds, starts the API and runs `scripts/smoke-api.mjs` (15 end-to-end checks).

### Database

- `20261215000000_refresh_tokens`: `RefreshToken` table (user, family id, unique token hash, expiry, revoked time; indexes on user and family; cascades with the user).
- Checked on a local PostgreSQL-compatible server (PGlite): all three migrations apply, `prisma migrate diff` reports no drift, the seed runs with and without `DEMO_PASSWORD`.

### Tests

84 tests (33 before today): shared 29 (+11 validation), db 3, API 39 (auth 18, business and roles 8, invoices 7 including 2 isolation tests, docs 3, config 3), web 13 (+6 session/cookie/redirect, +2 data). API tests run the real `AppModule` (guard, pipes, modules) with an in-memory account store.

Also verified by hand: the smoke script passes against the built API on PGlite, and in the browser the dashboard redirects to sign-in, shows an error for a wrong password, signs in and returns to the requested filter, refreshes tokens, signs out, validates the sign-up form, and a new business sees an empty dashboard.

### Open issues

- No rate limiting or account lockout on sign-in yet (day 9).
- Registration answers 409 for an email that already exists, so it reveals which emails have accounts; acceptable for now, revisit with email verification.
- No email verification, password reset, password change or user removal yet.
- Expired and revoked refresh tokens stay in the table; a clean-up job can come with the scheduled jobs on day 5.
- The shared invoice type still calls items `lines` (day 3).

## Day 3 — Customers and invoices ✅

**Date:** 2026-12-16

### Built

- **Shared rules** (`packages/shared/src/invoicing.ts`, `gst.ts`):
  - The invoice row type is now `InvoiceItem` and invoices have `items` (was `lines`), matching the database.
  - Per-item **discount** in paise, taken off before GST. Totals now report `subtotal`, `discount`, `taxable`, CGST/SGST/IGST and `total`. `supplyTypeFor()` picks CGST + SGST or IGST from the business and customer state codes.
  - Invoice state `issued` is now **`sent`**: Draft → Sent → (Cancelled). Payment status stays derived (due, partially paid, paid, overdue). `canDo()` says what each state allows: only drafts are edited, sent or deleted; drafts and sent invoices can be cancelled.
  - zod schemas for creating/updating customers and invoices and for the list queries (status, search, customer, date range, sort, order, page, page size), used by the API and the web forms.
  - `queryInvoiceViews()`: one implementation of search, filters, natural-order sorting and pagination, used by the API and by the demo data. `formatInvoiceNumber()` gives `PREFIX-0001`.
- **API**:
  - `customers` module: list (search, pages, invoice counts), get, create, update, delete. A customer with invoices cannot be deleted (409; the foreign key backs this up).
  - `invoices` module: list with search/filters/sort/pages, get one with per-item tax and payments, create draft, update draft (items replaced), send, cancel (refused when payments exist), delete draft.
  - **Numbering per business**: the API takes `Business.nextInvoiceNumber` with an `UPDATE … increment` in the same transaction as the insert, so concurrent creates queue on the row lock and never share a number. If a number already exists (for example after the prefix was changed back), it skips ahead. The owner sets the prefix with `PATCH /api/business`.
  - The place of supply is worked out by the API from the customer's state, and again on every draft edit.
  - Writes are limited to owners and accountants; viewers read only. Every query filters by the signed-in user's business; another business's ids answer 404.
  - State changes use conditional updates (`WHERE state IN (...)`), so a draft sent in the meantime is not edited.
  - Swagger: every new endpoint with request bodies from the zod schemas; version 0.3.0.
- **Web app**: navigation (Invoices, Customers); dashboard search box, invoice-date range, status tabs and pages (all in the URL); new/edit invoice form with any number of items, rupee input, discounts and live CGST/SGST or IGST totals; invoice page with per-item tax and Edit/Mark as sent/Cancel/Delete; customer list, add and edit forms with field errors; loading, error and not-found pages; empty states. Form parsing and API calls live in `lib/` (no business logic in React components).
- **Seed**: the demo business numbers invoices `PNS-0001`…`PNS-0007` and continues at `PNS-0008`; one item has a discount; customers can have an address.
- **CI smoke script**: 15 more end-to-end checks against PostgreSQL (create, number, IGST with discounts, edit, send, refuse edit, refuse customer delete, search, pages, isolation, cancel, five concurrent creates get distinct consecutive numbers, delete drafts and customers).

### Database

- `20261216000000_invoice_crud`: renames the enum value `issued` to `sent` (rows kept), adds `Business.invoicePrefix` (default `INV`) and `Business.nextInvoiceNumber`, `Customer.address` and `Customer.updatedAt`, `InvoiceItem.discount` (default 0), and indexes on `Invoice(businessId, issueDate)` and `Invoice(customerId)`.
- Checked on a local PostgreSQL-compatible server (PGlite): the migration upgrades a database holding an `issued` invoice (it becomes `sent`, items get discount 0), `prisma migrate diff` reports no drift, the seed runs, and the smoke script's sequential checks pass. PGlite serves every connection from one session, so the concurrent-numbering check can only be trusted on real PostgreSQL (CI).

### Tests

139 tests (84 before today): shared 46 (+17: discounts, totals, validation, search/filter/sort/pages, numbering, allowed actions), db 3, API 58 (+19: customers 7, invoice CRUD 12 — numbering, IGST, validation, lifecycle, overdue, cancel with payments, isolation, roles, list filters), web 32 (+19: form parsing, API client, URL queries, demo paging, server-rendered table and pager).

Also checked by hand in the browser against the API on PGlite: sign in, create an invoice with a discount (live totals match the saved invoice), edit it to an out-of-state customer (switches to IGST), mark it as sent (shows Due with balance), customer validation (GSTIN/state mismatch), add a customer, search and page the invoice list.

### Decisions

- Numbers are given when a draft is created, so a deleted draft leaves a gap in the sequence. Only drafts can be deleted; sent invoices are cancelled instead and keep their number.
- Status filtering, sorting and paging happen in the API after the business's invoices are loaded (status depends on today and payments). Fine for a small business's volume; a SQL version can come with the dashboard work if needed.
- Discounts are per item and in rupees (not percentages), which keeps the GST arithmetic exact.

### Open issues

- The invoice form lists the first 100 customers; a searchable picker is needed for larger customer lists.
- The web app does not hide write buttons from viewers yet; the API refuses with 403 and the page shows the message.
- Rate limiting and account lockout are still open (day 9).
- Expired refresh tokens still need a clean-up job (day 5).

## Day 4 — PDF bill upload and extraction ✅

**Date:** 2026-12-17

Built on the `day-3-invoices` branch: day 3 is finished and pushed, but its pull request could not be opened in this run (the browser was not signed in to GitHub), so this branch is stacked on it.

### Built

- **Shared rules** (`packages/shared/src/bills.ts`):
  - `extractBillFields(text, { ownGstin })` picks the bill number, vendor name, vendor GSTIN, bill date, taxable value, CGST, SGST/UTGST, IGST and total out of a PDF's text. It understands lakh grouping (`1,18,000.00`), `Rs.`/`₹`/`INR`, rates written next to amounts (`CGST @ 9% 900.00`), day-first dates (`05/12/2026`, `5-12-26`, `05.12.2026`, `5 Dec 2026`) and ISO dates. It never takes the due date, skips the business's own GSTIN, and does not read "Sub total" or "Total GST" as the bill total.
  - The result lists the required fields that were not found (`missing`) and plain-language `warnings` (vendor guessed from the first line, several GSTINs, amounts that do not add up, both IGST and CGST/SGST, scanned PDF without text). Nothing is corrected silently.
  - `saveBillSchema` (amounts in paise): vendor, optional GSTIN, bill number, date, taxable value, GST and total; IGST or CGST + SGST but not both; CGST equals SGST; total equals taxable value plus GST within ₹1 of rounding. `listBillsQuerySchema`, `looksLikePdf()` (magic bytes), `safePdfFileName()`, upload limits.
- **API** (`apps/api/src/bills`):
  - `POST /api/bills/upload` (owner, accountant): multipart field `file`, held in memory only, cut off at 5 MB (413). The bytes must start with `%PDF-` and the type must be a PDF type (415). The same file twice gives 409 with the existing `billId` (SHA-256, backed by a unique index). The text is read with pdf.js through `unpdf` (no native code; font `eval`, font loading and system fonts off; 20 pages and 15 seconds at most). Damaged, password-protected, too long or too slow files give 422 with a `reason`. A PDF without text is stored with every field missing.
  - `GET /api/bills` (status, search, pages), `GET /api/bills/:id` (with the extraction result), `GET /api/bills/:id/document` (the PDF, `application/pdf`, `nosniff`, `no-store`), `PUT /api/bills/:id` (save the checked details; a vendor's bill number can be saved only once, 409), `DELETE /api/bills/:id`.
  - Viewers read only; every query is scoped to the signed-in business (another business's bill answers 404).
  - Swagger: multipart upload with a binary `file`, every response code, request body from the shared schema; version 0.4.0.
- **Web app**: "Bills" in the navigation; `/bills` with status tabs, search, pages and empty states; `/bills/upload` (checks type and size before sending; links to the existing bill on a duplicate); `/bills/:id` review page with the extracted details next to the PDF, fields not found highlighted, warnings listed, save and delete. `/bills/:id/document` streams the PDF from the API with the session cookie. Server actions accept up to 6 MB. Form rules live in `lib/bills.ts`.
- **Scripts**: `scripts/sample-bill.mjs` writes a fictional bill PDF; the CI smoke script uploads, reads, saves, downloads and deletes a bill and checks duplicates, non-PDFs and isolation against PostgreSQL.
- Node.js 22.12 or later is now required (the CommonJS API loads the ES-module `unpdf` with `require`). CI already uses Node 22.

### Database

- `20261217000000_purchase_bills`: `BillStatus` enum (`needs_review`, `saved`), `PurchaseBill` (nullable extracted fields, file name, size, page count, SHA-256, extraction result as JSON, uploader; unique business + SHA-256; indexes on business + status and business + bill date) and `BillDocument` (the PDF bytes, one per bill, deleted with it).
- Checked on a local PostgreSQL-compatible server (PGlite): the migration applies on top of day 3, `prisma migrate diff` reports no drift, the seed runs, and against the built API the smoke script's bill checks all pass. (Its two concurrent-numbering checks fail on PGlite, which serves every connection from one session; that is known from day 3 and they run on real PostgreSQL in CI.)

### Tests

172 tests (139 before today): shared 61 (+15: extraction of intra- and inter-state bills, scanned PDFs, missing fields, due dates and own GSTIN, warnings, totals that are not the bill total, amounts and dates, PDF bytes, file names, save rules, list queries), db 3, API 70 (+12: real PDFs generated in the test and read by pdf.js; missing, empty, oversized, spoofed and non-PDF files; damaged, too-long, password-protected and slow PDFs; duplicates; review and save; duplicate bill numbers; roles; isolation; delete; Swagger), web 38 (+6: file checks, form parsing, filling the form from a bill, multipart requests).

### Decisions

- Extraction is rule-based on the PDF text, not machine learning: predictable, fast, free and easy to test. The user always reviews before saving.
- PDFs are stored in PostgreSQL rather than on disk or in object storage, so there is nothing else to configure or back up. Bills are small and limited to 5 MB; moving to object storage later only touches `BillDocument`.
- The extraction result is kept as uploaded, so it is possible to see later what was read and what a person changed.

### Open issues

- The browser check of the new pages was not done in this run: starting the web dev server needed an approval nobody could give while the run was unattended. The API was checked end to end; the pages are covered by unit tests of their form logic and by the build.
- pdf.js runs on the API's main thread; the 15-second limit stops waiting but not the work. Moving reading to a worker thread belongs with the day 9 hardening, together with upload rate limits.
- Password-protected PDFs are tested through the error mapping (a reader that throws pdf.js's `PasswordException`), not with an encrypted file.
- Image OCR (scans and photos) is a future enhancement.
- Two users saving the same vendor bill number at the same moment could both succeed (the check is not backed by a unique index, because bills that need review may have no number yet).
- Saved bills are not used anywhere else yet; the purchase side of the GST report comes on day 6.

## Day 5 — Payments and reminders ✅

**Date:** 2026-12-18

Built on the `day-4-pdf-bills` branch, which is itself stacked on `day-3-invoices`: both are finished and pushed, but their pull requests still could not be opened (the browser used for GitHub was not signed in), so this branch is stacked on them.

### Built

- **Shared rules**:
  - `packages/shared/src/payments.ts`: `recordPaymentSchema` (date, amount in paise, method, optional reference and notes), `checkPayment()` (only sent invoices; date between the invoice date and today; no more than the balance due; refuses paid, draft and cancelled invoices with a clear message), `paymentHistory()` (oldest first, balance after each payment), payment method labels.
  - `packages/shared/src/reminders.ts`: the schedule (3 days before the due date, on the due date, 1, 7, 15 and 30 days after, then every 30 days), `reminderStepFor()` (only the latest step counts, so missed days do not cause a burst of emails), `reminderKey()`, `planReminders()` (marks skips: already sent, customer without email), `reminderEmail()` (plain-text subject and body, mentions part payments), query schemas.
- **API**:
  - `payments` module: `GET /api/invoices/:id/payments`, `POST /api/invoices/:id/payments` (owner, accountant), `DELETE /api/invoices/:id/payments/:paymentId` (owner). The payment is checked and inserted in **one transaction with the invoice row locked** (`SELECT … FOR UPDATE`), so racing payments cannot overpay. The response carries the invoice's new status; status is still derived, never stored, so it changes the moment a payment is recorded or removed.
  - `reminders` module: `GET /api/reminders` (history, filters, pages), `GET /api/reminders/preview` (what today's run would do; `today=` to look at another day), `POST /api/reminders/run` (owner, accountant). Each reminder is **claimed in the database before the email is sent** (unique invoice + step), so overlapping runs never send one twice; failed sends are stored with the reason and retried on the next run.
  - Mail: console transport by default (emails go to the API log), SMTP through nodemailer when `SMTP_HOST` is set (works with free test inboxes such as Ethereal or a local Mailpit). Settings are checked at start-up.
  - Daily jobs: with `REMINDERS_ENABLED=true` the API checks every 10 minutes and, once a day from `REMINDER_HOUR` (India time), sends reminders for every business and deletes expired refresh tokens (open since day 2). No extra scheduler dependency.
  - Swagger: the new endpoints with request bodies from the shared schemas; version 0.5.0.
- **Web app**: the invoice page shows the payment history with the balance after each payment, a "Record a payment" form (prefilled with today and the full balance; date limited to the invoice date…today), Remove buttons, and the reminders sent for the invoice. New `/reminders` page: reminders due today with skip reasons, "Send N reminders now", and the paged history. "Reminders" in the navigation (which now wraps on small screens). Form parsing lives in `lib/payments.ts` and `lib/reminders.ts`.
- **CI smoke script**: part payment, overpayment refused, other business refused, two simultaneous payments of the whole balance (one recorded, the other sees the invoice paid), history with running balance, paid status, removal reopens the balance; reminder preview against the seed (PNS-0003 due today is sent, PNS-0002 is skipped for lack of an email), a second run sends nothing, history and isolation.

### Database

- `20261218000000_payments_and_reminders`: `Payment.notes` and `Payment.recordedById` (user, set null on delete); enums `ReminderKind` (`before_due`, `due_today`, `overdue`) and `ReminderStatus` (`pending`, `sent`, `failed`); table `Reminder` (business, invoice, kind, offset days, recipient, subject, status, error, attempts, created/sent times) with a **unique index on (invoice, kind, offset days)** and an index on (business, created).
- Checked on a local PostgreSQL-compatible server (PGlite): the migration applies on top of day 4, `prisma migrate diff` reports no drift, the seed runs, and the built API passes the smoke script's payment and reminder checks (the reminder email appeared in the API log). The concurrent checks (five invoices at once, two payments at once) do not work on PGlite, which serves every connection from one session ("unnamed prepared statement does not exist"); they run on real PostgreSQL in CI.

### Tests

207 tests (172 before today): shared 71 (+10: payment schema, payment checks, history order and balances, reminder schedule including repeats, paid/draft/cancelled invoices, planning and skips, email text, queries), db 3, API 87 (+17: part and full payments, history, overpayment, dates, drafts and cancelled invoices, cancel refused after payment, removing payments, roles, isolation; reminder runs, duplicates, paid invoices, part-payment text, failed sends and retries, preview of another day, roles and isolation, daily job timing and token clean-up, scheduler and mail settings; Swagger paths), web 46 (+8: payment form parsing, defaults, run summary, plan split, payment and reminder tables rendered on the server).

### Decisions

- Overpayments are refused rather than stored as credit: refunds and credit notes are a separate feature.
- Only owners can remove a payment; accountants can record them. Removal is a hard delete for now (an audit trail comes with day 9's logging work).
- Reminders follow one fixed schedule for all businesses; a per-business schedule can come later if needed.
- The scheduler is a timer inside the API instead of a separate worker or cron service, so there is nothing else to deploy. The database's unique index, not the timer, is what prevents duplicates, so running several API instances is safe.

### Open issues

- The browser check of the new pages was not done in this run: starting the web server needed an approval nobody could give while the run was unattended. The API was checked end to end; the pages are covered by server-rendering tests and the build.
- A reminder left `pending` by a crash in the middle of sending is not retried automatically.
- Reminder emails are plain text in English only.
- The web app still shows write buttons to viewers (the API answers 403 and the page shows the message).

## Step 6a — GST report (calculation and API) ✅

**Date:** 2026-12-22

The roadmap's day 6 is now split into 6a (report rules and API) and 6b (Excel and PDF export, report page). Built on `day-5-payments-reminders`, because the pull requests for days 3–5 still could not be opened (the browser used for GitHub was signed out).

### Built

- `packages/shared/src/gst-report.ts`: `buildGstReport()` adds up output tax on sent invoices (drafts and cancelled invoices carry no GST) and input tax on saved bills (bills waiting for review are left out) for a date range: taxable value, CGST, SGST, IGST and total for each side, a breakdown of sales by GST rate, the invoice and bill rows, and the net tax per head (output minus input; negative means more credit than tax). Optional filter on the sales' payment status (paid, partially paid, due, overdue). `monthRange()`, `reportRange()` and `gstReportQuerySchema` (a `month`, or `from` and `to` of at most a year).
- API `GET /api/reports/gst?month=YYYY-MM` (or `from`/`to`, optional `status`): every role can read it, scoped to the signed-in business. The bill store gained `listSavedBetween()`.
- Swagger documents the new endpoint.

### Tests

217 tests (207 before): shared 77 (+6: totals by rate, intra- and inter-state, drafts/cancelled/other months left out, status filter, saved bills only and net tax, month lengths and query rules), API 91 (+4: monthly report, date range and status filter, invalid periods, isolation and sign-in; docs path list), db 3, web 46.

### Open issues

- `npm audit --omit=dev --audit-level=high` now fails on every branch, main included: a new advisory (GHSA-f763-mv98-7rv9) for `mysql2`, which Prisma 7.10.1's CLI pins to 3.24.4. No Prisma 7 release has the fix, and an npm `overrides` entry makes npm drop the package instead of upgrading it. The project uses PostgreSQL only, so the MySQL code is never loaded, but CI's audit step will fail until this is decided (wait for a Prisma patch, or accept this one advisory in CI with a note).
- Net tax is shown per head; setting IGST credit off against CGST/SGST (the legal order of use) is not worked out.
- No report page in the web app yet (6b).

## Step 6b — GST report export and report page ✅

**Date:** 2026-12-23

### Built

- API `GET /api/reports/gst/xlsx` and `GET /api/reports/gst/pdf` (same `month` / `from`+`to` / `status` query as the JSON report) send the report as a download named `gst-report-<from>-to-<to>.<ext>`.
- Both files are written without new dependencies: `apps/api/src/reports/xlsx.ts` builds a minimal Office Open XML workbook and zips it with Node's `zlib` (deflate and CRC-32); `apps/api/src/reports/pdf.ts` writes A4 pages in Helvetica with a cross-reference table. `gst-export.ts` lays out the report: workbook sheets Summary (totals, net tax, sales by rate), Sales and Purchases with amounts as numbers in rupees; the PDF has the same tables, repeats table headers on new pages and uses Indian digit grouping.
- Web: a "GST report" page (`/reports`, new nav item) with a month or date-range picker and a sales status filter, the summary, sales by rate, and the invoice and bill rows (linked), plus "Download Excel" and "Download PDF" buttons. `/reports/gst/[format]` fetches the file from the API with the signed-in user's token, like the bill document route. The form is checked with the shared report rules (`lib/reports.ts`).

### Tests

228 tests (217 before): API 98 (+7: Excel and PDF downloads with headers and content, invalid periods and sign-in for exports, zip/PDF structure, column names, rupee formatting; docs path list), web 50 (+4: report form defaults, month, range, errors), shared 77, db 3. The generated workbook opens in openpyxl and the PDF text was read back with unpdf (3 pages for 90 invoices).

### Open issues

- `npm run build` crashes inside Next.js's static workers on this Windows machine when `NODE_OPTIONS=--no-experimental-webstorage` is set; the flag is only needed for the tests, so the checks run the build without it.
- PDF text is ASCII only (Helvetica, WinAnsi): non-Latin customer or vendor names show as `?`. Embedding a Unicode font would fix this.
- `npm audit` still fails on the `mysql2` advisory inside Prisma's CLI (see step 6a).

## Step 7a — Bank CSV upload ✅

**Date:** 2026-12-24

### Built

- Shared `bank.ts`: an RFC 4180 CSV reader (quotes, CRLF, BOM) and `parseBankStatement`, which finds the header row in the first 20 rows (Date, Description/Narration/Particulars, Amount with optional Cr/Dr type, or Withdrawal/Deposit columns, optional Reference/UTR), reads Indian date formats (05/12/2026, 05-Dec-2026, 2026-12-05 …) and amounts (lakh grouping, `-`, `(…)`, `Cr`/`Dr`), skips footer lines without a date and reports bad rows with line numbers. Money in is positive paise, money out negative.
- Duplicate detection: each line gets a fingerprint (date, amount, reference, description and its repeat number in the file). Uploading the same or an overlapping statement skips lines already stored, while two genuine identical payments in one file stay two lines (they are listed as `repeatedRows`).
- DB: `BankImport` and `BankTransaction` (unique business + fingerprint), migration `20261224000000_bank_imports`.
- API (`bank` tag): `POST /api/bank/imports/preview` (check only, marks `duplicate`), `POST /api/bank/imports` (stores new lines; a file with any invalid row is refused as a whole with `rows[]`), `GET /api/bank/imports`, `GET /api/bank/transactions?from&to`. Owner/accountant upload, viewers read; 2 MB and 5,000-line limits; binary files (Excel) get 415.

### Tests

266 tests (228 before): shared 107 (+30: CSV quoting, date and amount formats, header detection, repeats, row errors), API 106 (+8: preview, import and re-import of overlapping files, invalid rows, missing/empty/binary/oversized files, date filter, business separation, roles; docs path list), web 50, db 3.

### Open issues

- No web page for the upload yet; it comes with matching in step 7b.
- Only UTF-8 CSV is read; statements exported as `.xls`/`.xlsx` must be saved as CSV first.
- The `npm run build` / `NODE_OPTIONS` and `npm audit` (Prisma `mysql2`) notes from step 6b still apply.

## Step 7b — Match bank lines to invoices ✅

**Date:** 2026-12-25

### Built

- Shared `bank-matching.ts`: `suggestMatches` ranks open invoices for a line of money received (invoice number in the description or reference, ignoring case and punctuation but not as the start of a longer number; amount equal to the balance due or a part payment; customer name words; date near the due date). Lines that would overpay, predate the invoice or are money out get no suggestion; at most 3, score 30 or more.
- DB: `BankTransaction.paymentId` (unique, `SET NULL` when the payment is deleted), migration `20261225000000_bank_matching`.
- API: `GET /api/bank/transactions/unmatched` (money in with `suggestions[]`), `POST /api/bank/transactions/:id/match` `{ invoiceId }` records a bank transfer payment for the line's date, amount and reference and links it, locking the line and the invoice in one transaction (same payment rules as manual payments; 409 if already matched), `DELETE /api/bank/transactions/:id/match` undoes it. Transactions now carry `match`. An invoice becomes paid only after a person confirms.
- Web: new **Bank** page (nav): upload a statement CSV, see money received with suggested invoices and confirm a match, undo recent matches.

### Tests

280 tests (266 before): shared 116 (+9 matching rules), API 109 (+3: suggestions without paying, confirm, refusals, undo, business separation, roles; docs path list), web 52 (+2 page helpers), db 3.

### Open issues

- Only suggested invoices can be confirmed on the page; a line no invoice fits is paid by recording the payment on the invoice by hand (it then stays in the unmatched list).
- The upload on the Bank page imports directly; the API preview is not shown in the web app yet.
- The `npm run build` / `NODE_OPTIONS` and `npm audit` (Prisma `mysql2`) notes from step 6b still apply.

## Step 8a — Analytics API ✅

**Date:** 2026-12-26

### Built

- Shared `analytics.ts`: `buildAnalytics` works out revenue (sent invoices by issue date, with GST) and money collected for a period, what is outstanding and overdue today, monthly cash flow (money in = payments by payment date, money out = saved bills by bill date, one row per month), the top 5 overdue customers (grouped by customer, with the oldest days overdue) and the 10 newest activity items (invoice sent, payment received, bill saved). `analyticsQuerySchema` takes `from` and `to` (at most a year) or neither; the default is the 12 months ending today.
- API: `GET /api/analytics` (new `AnalyticsModule`, documented in Swagger).

### Tests

289 tests (280 before): shared 120 (+4: months across a year end, default range, query rules, grouping and exclusions), API 114 (+5: default period totals, cash flow, top overdue customers, activity order, date range, business separation, bad ranges and sign-in; docs path list), web 52, db 3.

### Open issues

- Activity is derived from invoice, payment and bill dates, not from an audit trail, so items on the same day have no time order.
- Money out counts only saved bills, not bank lines paid out.
- The `npm run build` / `NODE_OPTIONS` and `npm audit` (Prisma `mysql2`) notes from step 6b still apply.

## Step 8b — Dashboard charts and date filters ✅

**Date:** 2026-12-27

### Built

- Web: new `/dashboard` page (first item in the main navigation) on `GET /api/analytics`: totals cards (invoiced, collected, outstanding, overdue), a monthly cash flow bar chart (money in and out, net for the period), top overdue customers as bars linking to their overdue invoices, and recent activity linking to invoices and bills.
- Date filter: last 3, 6 or 12 months, this financial year (from 1 April) or a custom range, checked with the API's rules (`lib/dashboard.ts`).
- Charts are plain HTML and CSS (`components/Charts.tsx`), rendered on the server with no new dependency; the cash flow chart scrolls sideways on small screens and has a visually hidden table for screen readers. Layout stacks on mobile and uses a 3-column grid on large screens.

### Tests

298 tests (289 before): web 61 (+9: default and quick periods, financial year, custom range and errors, month labels and bar scaling, chart output and empty states), shared 120, API 114, db 3.

### Open issues

- Not checked in a browser (no browser checks in daily runs); the page needs the API, demo mode shows the "needs the API" notice.
- The step 8a and 6b open issues still apply.

## Step 9a — Security: rate limiting, headers, error handling, logging ✅

**Date:** 2026-12-28

### Built

- API `configureApp()` (shared by `main.ts` and the tests) adds, with no new dependency: security headers on every response (nosniff, frame deny, no-referrer, HSTS, strict CSP except on `/docs`, no `X-Powered-By`); an in-memory fixed-window rate limit per client IP (300 requests a minute overall, 10 a minute for login, register and refresh; 429 with `Retry-After`); a global exception filter (HTTP errors keep their body, unexpected errors become a 500 with the request id and are only logged with their stack; body-parser errors become a JSON 400).
- Structured logging: `JsonLogger` writes one JSON line per log entry (replaces Nest's text logger in `main.ts`); every request gets an `X-Request-Id` (a safe incoming one is kept) and one log line with method, path without the query, status and duration.
- New settings `RATE_LIMIT_ENABLED`, `RATE_LIMIT_WINDOW_SECONDS`, `RATE_LIMIT_MAX`, `RATE_LIMIT_AUTH_MAX`, `TRUST_PROXY`, `LOG_LEVEL`, documented in the README.

### Tests

309 tests (298 before): API 125 (+11: headers, request ids, request log lines, JSON 404 and broken-JSON errors, auth and general rate limits, settings checks, exception filter, JSON logger levels), shared 120, web 61, db 3.

### Open issues

- The rate limit lives in memory, so it is per API instance and resets on restart; several instances would need a shared store.
- Behind a hosting proxy `TRUST_PROXY` must be set, or all clients share one limit.
- The step 8a and 6b open issues still apply.

## Step 9b — Playwright end-to-end tests ✅

**Date:** 2026-12-29

### Built

- New workspace `e2e` (`@invoicedesk/e2e`) with Playwright 1.66.1 and Chromium. Its config starts the built API (rate limiting off) and the web app on ports 4100 and 3100, or reuses running ones with `E2E_REUSE_SERVERS=1`.
- Tests (each registers its own business, so they need no seed and never share data): register, sign out and sign in again (also at a phone size); a signed-out visit to `/customers` goes to sign in and back; a wrong password shows an error; the main flow — add a customer from the new-invoice form, create a ₹2,360 invoice (CGST + SGST), mark it sent, record the full payment, then find it on the invoice list, the dashboard totals and the GST report, and download the Excel export.
- New CI job `e2e` runs them against PostgreSQL 17 and uploads the HTML report on failure. Root script `npm run test:e2e`; README section on running them; roadmap rows 6 to 9 marked done.

### Tests

`npm test` unchanged at 309 (API 125, shared 120, web 61, db 3); the e2e package typechecks and lints. The e2e tests themselves were not run locally (no PostgreSQL or browser in this run); their first real run is the CI `e2e` job on main.

### Open issues

- If the first CI run shows a wrong selector or assumption, fix it in the next step.
- The step 9a, 8a and 6b open issues still apply.

## Step 10a — Release docs: environment, deployment, demo data, architecture ✅

**Date:** 2026-12-30

### Built

- Fixed the first CI failure of the 9b e2e tests: a new business has no customers, so `/invoices/new` offers an "Add customer" link instead of the form's "New customer" button; the test now clicks the right one.
- `docs/environment.md`: every variable of the API, the web app, the seed, the smoke script and the e2e tests (checked against every `env.*` read in the code), with `apps/api/.env.example` and `apps/web/.env.example`. The README's long API table now points there.
- `docs/deployment.md`: a free-plan setup — PostgreSQL on Neon, the API on Render (build, migrate, start, health check, `TRUST_PROXY`), the web app on Vercel or a second Render service — with the sleep and reminder caveats of free instances, updating, rollback and a checklist.
- `docs/demo-data.md`: the web app's demo mode and the seeded demo business, with each invoice and the status it shows.
- `docs/architecture.md`: Mermaid diagrams of the components, a payment request step by step and the data model, plus the main design rules. README links all four guides.

### Tests

`npm test` unchanged at 309 (API 125, shared 120, web 61, db 3); format, build, lint and typecheck pass. The e2e fix is checked by the CI `e2e` job on main (no PostgreSQL or browser in this run). The deployment guide was written from the code and build scripts, not tried on the services.

### Open issues

- The deployment guide has not been run end to end on Neon, Render and Vercel; the first real deploy may need small corrections.
- CI's `build, lint, typecheck and test` job still stops at `npm audit` because of the mysql2 advisory in Prisma's CLI (see 6a).
- The step 9a, 8a and 6b open issues still apply.

## Step 10b — README and CHANGELOG final pass ✅

**Date:** 2026-12-31

### Built

- `CHANGELOG.md` (Keep a Changelog): everything planned for 1.0.0 by area, the security measures and the known issues, under `[Unreleased]` because no version is tagged yet.
- README: the status now says the first release is feature-complete; "What it will do" became "What it does" with every built feature; the roadmap marks day 10 done and lists steps 11 to 15.
- README: the endpoint table gained the GST report, bank and analytics endpoints (checked against the controllers), and the pages table gained `/dashboard`, `/reports`, `/bank` and `/customers/new`.
- README: new "How the GST report works" and "How bank matching works" sections, written from the shared rules.
- Screenshots from the old day 10 scope are left out: this run has no browser.

### Tests

Docs only. `npm test` unchanged at 309; format, build, lint and typecheck pass.

### Open issues

- v1.0.0 is not tagged: waiting for the user's OK (the package versions are still 0.1.0 and Swagger says 0.5.0; both should move to 1.0.0 with the tag).
- The step 10a open issues still apply.

## Step 11a — Customer statement ✅

**Date:** 2026-12-31

### Built

- Shared `statement.ts`: `buildCustomerStatement` gives the opening balance (sent invoices before the period less payments before it), every invoice and payment in the period with the running balance (an invoice before a payment on the same day, then natural number order) and the closing balance. Drafts and cancelled invoices do not count. `statementQuerySchema` takes `from`/`to` (both or neither, at most two years); `statementRange` defaults to the financial year so far.
- API: `GET /api/customers/:id/statement` (JSON, with the business name and the customer's GSTIN and address) and `GET /api/customers/:id/statement/pdf` (A4, balances marked Dr/Cr), readable by every role, 404 for another business's customer. The GST PDF's page and table layout moved into a reusable `PdfReport` writer, and the download helper is shared.
- Web: `/customers/:id/statement` with a date range form, totals cards, the ledger (invoice links, running balance in words: owed, in advance, settled) and a Download PDF button; a "Statement" button on every customer row. The GST report's download route now uses a shared `proxyApiFile` helper.
- README and CHANGELOG list the new endpoints and page.

### Tests

`npm test` 333 (API 131, shared 129, web 70, db 3): new statement rule tests, API tests for totals, the date range, bad ranges, the PDF and isolation, and web tests for the form and the download helper. Format, build, lint and typecheck pass. The page was not opened in a browser in this run.

### Open issues

- The statement has no e2e test yet (planned with 15c).
- The step 10b and 10a open issues still apply.

## Step 11b — Credit notes ✅

**Date:** 2027-01-01

### Built

- Shared `credit-notes.ts`: credit notes numbered `CN-0001` onwards per business; each line is a taxable amount at a GST rate with tax worked out like an invoice item. `checkCreditNote` allows only sent invoices with money owed, dates between the invoice date and today, rates that are on the invoice, no more per rate than the invoice's taxable value at that rate (earlier notes included) and no more than the balance due. `balanceDue`, the payment status, payment history, the dashboard summary, the GST report (credit notes dated in the period, listed apart from sales and taken off the net tax) and the customer statement (a `credit_note` entry and `totalCredited`) all count them.
- Database: `CreditNote` and `CreditNoteItem` tables and `Business.nextCreditNoteNumber` (migration `20270101000000_credit_notes`); `invoiceDetails` loads credit notes with every invoice.
- API: `GET/POST /api/invoices/:id/credit-notes` (issue: owner or accountant), checked and inserted under the same invoice row lock as payments; invoice details and payment history return `credited`; an invoice with credit notes cannot be cancelled. The GST Excel export has a "Credit notes" sheet, the GST and statement PDFs list them.
- Web: a credit notes section on the invoice page (list and a one-line form limited to the invoice's rates), the credited amount in the totals, credit notes in the GST report page and the statement page.
- Fixed the invoice lifecycle API test, which failed once its fixed due date (2026-12-31) had passed.

### Tests

`npm test` 361 (API 139, shared 143, web 75, db 4): credit note rules, GST report and statement with credit notes, mapping, API tests for issuing, limits, settling, cancelling, roles and isolation, export tests, and web tests for the form and the section. Format, build, lint and typecheck pass. The migration was generated with `prisma migrate diff` and not run against a database in this run; the pages were not opened in a browser.

### Open issues

- The web form issues one line per credit note (the API takes up to 20); there is no credit note PDF yet.
- A fully credited invoice with no payment shows as "paid" (settled).
- Credit notes have no e2e test yet (planned with 15c).
- The step 10b and 10a open issues still apply.

## Step 11c — Quotations ✅

**Date:** 2027-01-01

### Built

- Shared `quotations.ts`: quotations numbered `QUO-0001` onwards per business, states draft → sent → accepted / declined → converted, an `expired` status for a sent quotation past `validUntil`, `quotationActionProblem` for what each state allows (an expired quotation can only be declined), request schemas reusing the invoice item rules, list filtering and views. `addDays` moved into the shared date helpers.
- Database: `Quotation` and `QuotationItem` tables, `Business.nextQuotationNumber`, and a unique `invoiceId` link to the invoice a quotation became (migration `20270101010000_quotations`).
- API: `/api/quotations` list, get, create, edit, delete (drafts), send, accept, decline, `convert` (a draft invoice with the same customer, items and notes, dated today and due in 15 days, created in the same transaction that marks the quotation converted, so it happens once) and an A4 PDF. The invoice store's numbering moved into `insertDraftInvoice` so it runs inside the conversion's transaction.
- Web: `/quotations` (status tabs, search, pages), new and edit pages reusing the invoice form with "Quotation date" and "Valid until", a detail page with the allowed actions, PDF download and a link to the converted invoice, and a Quotations link in the navigation.

### Tests

`npm test` 382 (API 147, shared 151, web 79, db 5): quotation rules, mapping, API tests for numbering, GST, editing, the state flow, expiry, one-time conversion, the list, the PDF, roles and isolation, and web tests for the form rules and the list. Format, build, lint and typecheck pass. The migration was generated with `prisma migrate diff` and not run against a database in this run; the pages were not opened in a browser.

### Open issues

- Deleting the draft invoice made from a quotation clears the link but leaves the quotation marked converted.
- Quotations are not emailed to customers; "sent" is recorded by hand.
- Quotations have no e2e test yet (planned with 15c).
- The step 11b, 10b and 10a open issues still apply.

## Step 12a — Recurring invoices ✅

**Date:** 2027-01-02

### Built

- Shared `recurring.ts`: weekly, monthly, quarterly and yearly schedules with an optional last date, dates always counted from the start date (31 January → 28 February → 31 March; `addMonths` added to the date helpers), `nextOccurrence`, `dueOccurrences` (at most 12 per run), a preview of the coming invoices with due dates, active / paused / finished status, `recurringActionProblem`, request schemas reusing the invoice item rules, list filtering and views.
- Database: `RecurringInvoice` and `RecurringInvoiceItem` tables with `nextDate` and `lastDate`, and `Invoice.recurringInvoiceId` + `recurringDate` under a unique index, so a schedule date can never become two invoices (migration `20270102000000_recurring_invoices`).
- API: `/api/recurring-invoices` list, get (with the next six invoices and the invoices written), create, edit (the next date is worked out again after the latest draft), pause, resume (from today, skipping missed dates), delete (invoices stay), `generate` for one schedule and for all due schedules of the business. A run moves the schedule's next date in the same transaction that writes the drafts, guarded by the expected next date. The daily jobs write the due drafts of every business before sending reminders.
- Web: `/recurring` (status tabs, search, "Write due drafts now"), new and edit pages reusing the invoice form with a schedule section and a live preview of the first three dates, a detail page with the actions, the coming invoices and links to the invoices written, and a Recurring link in the navigation.

### Tests

`npm test` 410 (API 155, shared 164, web 85, db 6): schedule date rules (month ends, leap years, end dates, catch-up limit), requests and views, the mapping, API tests for GST, one draft per date and nothing on a second run, finishing, pause and resume, edits after drafts, business-wide and daily runs, listing, deletion, roles and isolation, and web tests for the form, the preview and the list. Format, build, lint and typecheck pass. The migration was generated with `prisma migrate diff` and not run against a database in this run; the pages were not opened in a browser.

### Open issues

- Drafts are written but not sent automatically; each one is checked and sent by hand.
- Editing a schedule does not change drafts it already wrote.
- Recurring invoices are not in the demo data and have no e2e test yet (e2e planned with 15c).
- The step 11c, 11b, 10b and 10a open issues still apply.

## Step 12b — Product and service catalogue ✅

**Date:** 2027-01-02

### Built

- Shared `products.ts`: goods and services, `productCodeProblem` (HSN codes for goods have 4, 6 or 8 digits and do not start with 99; SACs for services have 6 digits starting with 99), request schemas with the code checked against the kind, list query (search, kind, pages of up to 200) and `productItem`.
- Database: `Product` table with a unique name per business (migration `20270102010000_products`) and the mapping. The seed adds five demo products and services.
- API: `/api/products` list, get, create, edit and delete for owners and accountants (viewers read). Names are unique ignoring case (checked first, then by the unique index); the code is checked against the kind the product has after an edit.
- Web: `/products` (search, kind tabs, delete), add and edit pages with HSN/SAC hints, a Products link in the navigation, and an "Add from catalogue" picker on the invoice, quotation and recurring forms that fills a blank last row or adds one, with the name, price and GST rate.

### Tests

`npm test` 429 (API 160, shared 172, web 90, db 7): code rules, requests, the mapping, API tests for listing and filters, unique names, code checks after edits, deletion, roles and isolation, and web tests for the product form and the picker. Format, build, lint and typecheck pass. The migration was generated with `prisma migrate diff` and not run against a database in this run; the pages were not opened in a browser.

### Open issues

- Invoice items do not carry the HSN/SAC yet, so it is not printed on invoice PDFs or in the GST report.
- The picker loads the first 200 products by name; a larger catalogue needs a search box.
- The step 12a, 11c, 11b, 10b and 10a open issues still apply.

## Step 12c — Expenses ✅

**Date:** 2027-01-02

### Built

- Shared `expenses.ts`: twelve categories (rent, salaries, utilities, travel, office, marketing, software, professional fees, bank charges, repairs, taxes, other), request schemas (amount in paise up to ₹1 crore, payment method, optional payee and description), `expenseDateProblem` (never in the future), list query (date range, category, search, pages) and category totals. The dashboard analytics count expenses as money out and add `expenses` (total, per month, per category) and an `expense_paid` activity.
- Database: `Expense` table indexed by business and date (migration `20270102020000_expenses`) and the mapping. The seed adds three months of demo expenses.
- API: `/api/expenses` list (with the sum and category totals of every match, not only the page), get, create, edit and delete for owners and accountants; `/api/analytics` now includes expenses.
- Web: `/expenses` (this month by default, a month picker, all months, category tabs, search, the total and the largest categories), record and edit pages, an Expenses link in the navigation, and an expenses panel on the dashboard with monthly bars linking to each month and the largest categories.

### Tests

`npm test` 449 (API 165, shared 179, web 97, db 8): expense requests and totals, analytics with expenses, the mapping, API tests for filters and totals, future dates on create and edit, editing, deletion, the dashboard numbers, roles and isolation, and web tests for the expense form, month ranges and the dashboard chart. Format, build, lint and typecheck pass. The migration was generated with `prisma migrate diff` and not run against a database in this run; the pages were not opened in a browser.

### Open issues

- Categories are a fixed list; businesses cannot add their own yet.
- Expenses have no receipt upload and are not in the GST report (purchase bills with GST stay under Bills).
- The step 12b, 12a, 11c, 11b, 10b and 10a open issues still apply.
