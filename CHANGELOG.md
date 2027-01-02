# Changelog

All notable changes to InvoiceDesk are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Day-by-day details, test counts and open issues are in [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

## [Unreleased]

Everything below is planned to ship as **1.0.0**, the first release. No version has been tagged yet.

### Added

#### Accounts and teams

- Sign-up creates a business and its owner; sign-in with email and password.
- Short-lived access tokens (15 minutes) and one-time refresh tokens (30 days) that rotate on every use; reusing an old refresh token revokes the whole sign-in.
- Roles: `owner` (everything, including the business profile and team), `accountant` (invoices, payments, bills, reports), `viewer` (read-only).
- Business profile (name, GSTIN, state, invoice number prefix) and team members.

#### Customers and invoices

- Customers with GSTIN, state, email, phone and address; search, pages, invoice counts; a customer with invoices cannot be deleted.
- Invoices with any number of items, discounts before tax and GST at 0, 5, 12, 18 or 28%, split into CGST + SGST within a state or IGST across states.
- Invoice life: draft → sent → cancelled; only drafts can be edited or deleted. Numbers like `INV-0001` per business, never shared even when created at the same moment.
- Payment status (due, partially paid, paid, overdue) worked out from payments and today's date in India, never stored.
- Invoice list with search, status tabs, date range, sorting and pages.
- Customer statements: opening balance, every sent invoice and payment in the period with the running balance, and the closing balance, on a page or as a PDF.
- Credit notes against sent invoices (`CN-0001` onwards): lines at the invoice's GST rates, limited per rate and by the balance due, issued under the invoice lock. They lower the balance due, appear in the customer statement and take output tax back in the GST report and its exports. An invoice with credit notes cannot be cancelled.
- Quotations (`QUO-0001` onwards) with the invoice's items and GST, a validity date (expired once past it), send, accept and decline, a PDF, and a one-time conversion into a draft invoice. The web app has quotation pages and reuses the invoice form.
- Recurring invoices: weekly, monthly, quarterly or yearly schedules with an optional last date and days to pay, a preview of the coming invoices, pause and resume, and draft invoices written per schedule date by the daily jobs or on demand, never twice for the same date.
- Product and service catalogue: goods with 4, 6 or 8 digit HSN codes and services with SACs, a unit, a default price and GST rate, unique names per business, and an “Add from catalogue” picker on the invoice, quotation and recurring forms. The demo data has a small catalogue.
- Expenses outside purchase bills in twelve categories (rent, salaries, utilities, travel and more), with the payment method, payee and a note, never dated in the future. The expense list shows a month's total and the largest categories; the dashboard counts expenses as money out and shows monthly totals. The demo data has three months of expenses.

#### Bills

- PDF upload of vendor bills (up to 5 MB and 20 pages), checked by content, not by name.
- Extraction of the bill number, vendor, vendor GSTIN, date, taxable value, CGST, SGST/UTGST, IGST and total from the PDF's text, with missing fields and warnings listed for review.
- The same file or the same vendor bill number cannot be saved twice.

#### Payments and reminders

- Full and part payments by cash, UPI, bank transfer, cheque, card or other, with history and the balance after each payment; overpayments are refused and simultaneous payments can never overdraw an invoice.
- Email reminders 3 days before the due date, on it, and 1, 7, 15 and 30 days after (then every 30 days), each sent at most once; preview of today's run and a manual "send now".
- Emails go to the API log by default, or to any SMTP server.

#### Reports and bank

- GST report for a month or a date range: output tax on sent invoices, input tax on saved bills, net tax, sales by rate, with Excel and PDF downloads.
- Bank statement CSV upload with a preview, row errors and duplicate detection across overlapping statements.
- Suggested invoices for each line of money received (invoice number, amount, customer name); confirming a match records the payment, and a match can be undone.

#### Dashboard

- Invoiced, collected, outstanding and overdue totals, monthly cash flow (money in and out), top overdue customers and recent activity, for the last 3, 6 or 12 months, the financial year or a custom range.

#### Web app

- Next.js web app for every feature above, usable on a phone; a clearly labelled demo mode with fictional data when no API is configured.

#### Operations and documentation

- Swagger UI at `/docs` and OpenAPI JSON at `/docs-json`.
- Database migrations and a fictional demo business seed (Prisma, PostgreSQL).
- Guides for the architecture, every environment variable, deploying on free plans (Neon, Render, Vercel) and the demo data.
- CI: format, build, lint, typecheck and unit tests; the API and a smoke script against PostgreSQL 17; Playwright browser tests.

### Security

- Passwords hashed with bcrypt; unknown emails and wrong passwords get the same answer in the same time.
- Every query is scoped to the signed-in user's business, which never comes from the request.
- Security headers on every response, per-IP rate limits (stricter on sign-in), JSON errors without internal details, and one JSON log line per request with a request id.
- Tokens in the web app are kept in httpOnly cookies.

### Known issues

- `npm audit` reports an advisory in `mysql2`, a dependency of Prisma's command-line tool that InvoiceDesk never loads at run time; CI's audit step fails until Prisma ships a fix.
- The free-plan deployment guide has not yet been tried end to end on the hosting services.
- Bill extraction reads text PDFs only; scanned bills are stored with every field to fill in by hand.

[Unreleased]: https://github.com/katrine-daniel/InvoiceDesk/commits/main
