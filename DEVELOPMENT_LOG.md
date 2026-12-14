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
