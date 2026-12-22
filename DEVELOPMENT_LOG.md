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
