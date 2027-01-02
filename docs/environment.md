# Environment variables

InvoiceDesk reads its settings from environment variables only; nothing secret is stored in the repository. Each app has an example file with every variable and a safe placeholder:

- [`apps/api/.env.example`](../apps/api/.env.example) — the API, migrations and the demo seed
- [`apps/web/.env.example`](../apps/web/.env.example) — the web app

Copy one to `.env` (API) or `.env.local` (web) next to it and fill it in. Both names are ignored by git.

- **Next.js** reads `apps/web/.env.local` by itself.
- **The API and Prisma** do not read a file. Load it into your shell first, then run the commands as usual:

  ```bash
  set -a; . apps/api/.env; set +a
  npm run migrate:deploy -w @invoicedesk/db
  npm start -w @invoicedesk/api
  ```

  On a hosting service, enter the variables in its dashboard instead (see [deployment.md](deployment.md)).

## API

The API checks its settings when it starts and stops with a clear message if a value is missing or out of range.

| Variable                     | Required | Default                                         | Meaning                                                          |
| ---------------------------- | -------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`               | yes      |                                                 | PostgreSQL connection string                                     |
| `JWT_SECRET`                 | yes      |                                                 | Random string of 32+ characters that signs access tokens         |
| `PORT`                       | no       | `4000`                                          | Port to listen on                                                |
| `WEB_ORIGIN`                 | no       | `http://localhost:3000`                         | Origin allowed by CORS                                           |
| `ACCESS_TOKEN_TTL_SECONDS`   | no       | `900` (15 minutes)                              | Access token lifetime                                            |
| `REFRESH_TOKEN_TTL_DAYS`     | no       | `30`                                            | Refresh token lifetime                                           |
| `BCRYPT_ROUNDS`              | no       | `12`                                            | Password hashing cost (4–15)                                     |
| `REMINDERS_ENABLED`          | no       | `false`                                         | `true` runs daily recurring invoices, reminders and clean-up     |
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

Generate `JWT_SECRET` with `openssl rand -hex 32` (or any password manager's generator). Changing it signs everyone out, because existing access tokens stop verifying.

## Database tools and seed

Used by `npm run migrate:deploy`, `npm run migrate:dev` and `npm run seed` in `@invoicedesk/db`.

| Variable        | Required  | Meaning                                                                                                                     |
| --------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`  | yes       | The same PostgreSQL connection string as the API                                                                            |
| `DEMO_PASSWORD` | seed only | Password for the demo owner `owner@printnsign.example` (8–72 bytes, a letter and a digit); see [demo-data.md](demo-data.md) |

## Web app

| Variable              | Required | Default | Meaning                                                                                                       |
| --------------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `INVOICEDESK_API_URL` | no       |         | Base URL of the API including `/api`, e.g. `https://invoicedesk-api.onrender.com/api`. Unset = demo mode only |
| `PORT`                | no       | `3000`  | Port for `next start`                                                                                         |
| `NODE_ENV`            | no       |         | `production` (set by `next start`) marks the sign-in cookies `Secure`, so they are only sent over HTTPS       |

The web app calls the API from its own server, never from the browser, so `INVOICEDESK_API_URL` may point to an address that only the web server can reach. Tokens are kept in httpOnly cookies on the web app's domain.

## Scripts and tests

| Variable                       | Used by                 | Meaning                                                                 |
| ------------------------------ | ----------------------- | ----------------------------------------------------------------------- |
| `API_URL`                      | `scripts/smoke-api.mjs` | Address of a running API, without `/api` (e.g. `http://localhost:4000`) |
| `DEMO_PASSWORD`                | `scripts/smoke-api.mjs` | The password the database was seeded with                               |
| `E2E_API_PORT`, `E2E_WEB_PORT` | Playwright (`e2e`)      | Ports for the API and web app under test (defaults `4100` and `3100`)   |
| `E2E_REUSE_SERVERS`            | Playwright (`e2e`)      | `1` uses servers you already started instead of starting them           |
| `CI`                           | Playwright (`e2e`)      | Set by CI: retries a failed test once and refuses `test.only`           |
