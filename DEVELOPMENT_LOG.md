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
