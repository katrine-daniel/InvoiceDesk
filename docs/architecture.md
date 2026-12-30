# Architecture

InvoiceDesk is one npm-workspaces repository with two apps and two shared packages. The browser only talks to the web app; the web app talks to the API from its server; only the API talks to the database.

```mermaid
flowchart LR
  user([Browser])

  subgraph web["apps/web — Next.js 16"]
    pages["Pages and server actions<br/>dashboard, invoices, customers,<br/>bills, bank, reminders, reports"]
    session["Session cookies<br/>(httpOnly access + refresh token)"]
  end

  subgraph api["apps/api — NestJS 11"]
    guard["Security headers · rate limit ·<br/>JWT guard · roles · request log"]
    modules["auth · users · business · customers ·<br/>invoices · payments · bills · bank ·<br/>reminders · reports · analytics"]
    jobs["Daily jobs<br/>(reminders, token clean-up)"]
  end

  shared["packages/shared<br/>GST and money rules, statuses,<br/>request validation (zod)"]
  db["packages/db<br/>Prisma schema, migrations, seed"]
  pg[("PostgreSQL")]
  smtp[["SMTP server<br/>(optional)"]]

  user -- HTTPS --> pages
  pages --- session
  pages -- "REST /api + Bearer token" --> guard
  guard --> modules
  modules --> db
  jobs --> db
  db --> pg
  jobs -- reminder emails --> smtp
  pages -. imports .-> shared
  modules -. imports .-> shared
  db -. imports .-> shared
```

## The parts

| Part              | Does                                                                                                                                                                                 | Talks to                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| `packages/shared` | Pure functions and types: paise arithmetic, per-item GST (CGST/SGST or IGST), invoice numbering, derived payment status, India-time dates, bill text extraction, zod request schemas | nothing (no I/O)             |
| `packages/db`     | The Prisma schema and SQL migrations, a client factory (`createPrismaClient`, PostgreSQL driver adapter) and the demo seed                                                           | PostgreSQL                   |
| `apps/api`        | The REST API under `/api`, Swagger UI at `/docs`. Every request is scoped to the signed-in user's business; the role decides what it may change                                      | PostgreSQL, SMTP             |
| `apps/web`        | Server-rendered pages and server actions. Keeps tokens in httpOnly cookies and renews an expired access token with the refresh token. Shows a demo business when no API is set       | the API                      |
| `e2e`             | Playwright tests that start both apps and drive a real browser                                                                                                                       | the web app (and so the API) |
| `scripts`         | `smoke-api.mjs` (end-to-end check of a running API, used by CI) and `sample-bill.mjs` (writes a fictional bill PDF)                                                                  | the API                      |

Because `packages/shared` is used on both sides, the totals the invoice form shows while typing are computed by the same code the API uses when it saves, and request bodies are checked by the same schemas in the form and in the API.

## A request, step by step

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant W as Web app (server)
  participant A as API
  participant D as PostgreSQL

  B->>W: Submit "Record payment" (cookie)
  W->>A: POST /api/invoices/:id/payments<br/>Authorization: Bearer access token
  A->>A: Rate limit, verify JWT, reload user, check role
  A->>D: BEGIN; lock the invoice row
  A->>D: Sum payments, check the balance, insert the payment
  A->>D: COMMIT
  A-->>W: 201 payment + new totals
  W-->>B: Redirect to the invoice with "Payment recorded."
  Note over B,W: With an expired access token the web app first sends the browser through /auth/refresh,<br/>which swaps the refresh token for a new pair and returns to the page.
```

## Data model

```mermaid
erDiagram
  Business ||--o{ User : "has"
  User ||--o{ RefreshToken : "signs in with"
  Business ||--o{ Customer : "sells to"
  Business ||--o{ Invoice : "issues"
  Customer ||--o{ Invoice : "is billed"
  Invoice ||--|{ InvoiceItem : "lists"
  Invoice ||--o{ Payment : "is paid by"
  Invoice ||--o{ Reminder : "is chased by"
  Business ||--o{ PurchaseBill : "receives"
  PurchaseBill ||--o| BillDocument : "stored as"
  Business ||--o{ BankImport : "uploads"
  BankImport ||--|{ BankTransaction : "contains"
  BankTransaction |o--o| Payment : "matched to"
```

- **Money** is stored as whole paise (`Int`), never as floating point.
- **Payment status is not a column.** An invoice stores only `draft`, `sent` or `cancelled`; _due_, _partially paid_, _overdue_ and _paid_ are worked out from its payments and today's date in India.
- **Tenancy**: every business-owned table carries `businessId`, and the API takes it from the signed-in user, never from the request.
- **Uniqueness does the concurrency work**: invoice numbers, one reminder per (invoice, step), one upload per file hash and one bank statement line per fingerprint are unique keys, so retries and parallel runs cannot create duplicates.

## Where things run in production

See [deployment.md](deployment.md): PostgreSQL on Neon, the API on Render, the web app on Vercel (or Render). Settings come only from environment variables ([environment.md](environment.md)).
