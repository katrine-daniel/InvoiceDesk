# Deploying on free plans

InvoiceDesk needs three things: a PostgreSQL database, a Node.js service for the API and a host for the Next.js web app. This guide uses free plans that need no credit card at the time of writing:

| Part         | Service                              | Why                                                           |
| ------------ | ------------------------------------ | ------------------------------------------------------------- |
| Database     | [Neon](https://neon.tech) (Free)     | Managed PostgreSQL 17 with a connection string and backups    |
| API          | [Render](https://render.com) (Free)  | Runs `node` from a GitHub repository, with HTTPS and a URL    |
| Web app      | [Vercel](https://vercel.com) (Hobby) | Builds and serves Next.js with no configuration file          |
| Email (opt.) | Any SMTP provider with a free plan   | Reminder emails; without SMTP they are written to the API log |

Free plans change. Check each provider's current limits before relying on them for real customers. Vercel's Hobby plan is for non-commercial use; a business using InvoiceDesk for real work can host the web app on a second Render web service instead (see [the alternative](#alternative-web-app-on-render)).

The whole setup takes about 20 minutes. Every variable mentioned here is described in [environment.md](environment.md).

## 1. Database on Neon

1. Create a project (choose the region closest to your users, e.g. Singapore or Mumbai if offered) with PostgreSQL 17.
2. On the project dashboard, copy the connection string. Keep **Connection pooling off** for this one: Prisma migrations need a direct connection. It looks like `postgresql://user:password@ep-....neon.tech/neondb?sslmode=require`.
3. That string is your `DATABASE_URL`. Keep it out of the repository.

## 2. API on Render

Create a **Web Service** from your fork of the repository, with these settings:

| Setting           | Value                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root directory    | _(empty — the repository root, so npm workspaces resolve)_                                                                                                                           |
| Runtime           | Node                                                                                                                                                                                 |
| Build command     | `npm ci --include=dev && npm run build -w @invoicedesk/shared && npm run build -w @invoicedesk/db && npm run build -w @invoicedesk/api && npm run migrate:deploy -w @invoicedesk/db` |
| Start command     | `npm start -w @invoicedesk/api`                                                                                                                                                      |
| Health check path | `/api/health`                                                                                                                                                                        |
| Instance type     | Free                                                                                                                                                                                 |

Environment variables:

| Variable            | Value                                                                           |
| ------------------- | ------------------------------------------------------------------------------- |
| `NODE_VERSION`      | `22`                                                                            |
| `DATABASE_URL`      | The Neon connection string                                                      |
| `JWT_SECRET`        | Output of `openssl rand -hex 32` (Render's **Generate** button also works)      |
| `WEB_ORIGIN`        | The web app's URL from step 3, e.g. `https://invoicedesk.vercel.app`            |
| `TRUST_PROXY`       | `1` (Render puts one proxy in front of the service)                             |
| `REMINDERS_ENABLED` | `true` if you want reminder emails, plus the `SMTP_*` and `MAIL_FROM` variables |

Render sets `PORT` itself. The build applies any new migrations, so every deploy leaves the database schema up to date. Migrations run before the new version starts, while the old one is still serving; most only add tables and columns, but read a new migration before deploying it, because a rename can briefly break the old version.

When the deploy is live, `https://<your-service>.onrender.com/api/health` answers `{"status":"ok"}` and the API docs are at `/docs`.

**Free-plan behaviour to know about:**

- The service sleeps after a while without requests, and the first request after that takes up to a minute while it starts. Reload the page once it is up.
- While asleep, the daily reminder job does not run. It catches up when the service wakes (only the latest reminder step per invoice is sent, never a backlog). If reminders must go out on time, keep the service awake with a free uptime monitor that calls `/api/health` every 10 minutes, as long as the plan's monthly instance hours cover a full month for one service.
- Rate limits are kept in memory, which is right for a single instance.

## 3. Web app on Vercel

Import the same repository as a new project:

| Setting          | Value                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------- |
| Framework        | Next.js (detected)                                                                      |
| Root directory   | `apps/web`                                                                              |
| Install command  | `cd ../.. && npm ci`                                                                    |
| Build command    | `cd ../.. && npm run build -w @invoicedesk/shared && npm run build -w @invoicedesk/web` |
| Output directory | _(default)_                                                                             |

Environment variable:

| Variable              | Value                                     |
| --------------------- | ----------------------------------------- |
| `INVOICEDESK_API_URL` | `https://<your-service>.onrender.com/api` |

Deploy, then put the web app's URL into `WEB_ORIGIN` on Render if it differs from what you guessed. Open the URL, choose **Create an account**, and you are the owner of a new business.

The web app talks to the API from its own server, so the browser only ever sees the web app's domain and the sign-in cookies stay first-party.

### Alternative: web app on Render

Create a second Render Web Service from the same repository:

- Build command: `npm ci --include=dev && npm run build -w @invoicedesk/shared && npm run build -w @invoicedesk/web`
- Start command: `npm start -w @invoicedesk/web`
- Environment: `NODE_VERSION=22`, `INVOICEDESK_API_URL` as above.

It sleeps like the API does, so the first visit after a quiet spell is slow.

## 4. Optional: demo data

To show InvoiceDesk to someone without typing invoices, seed the fictional demo business into the same database from your own computer (see [demo-data.md](demo-data.md)):

```bash
npm ci && npm run build -w @invoicedesk/shared && npm run build -w @invoicedesk/db
DATABASE_URL='<Neon connection string>' DEMO_PASSWORD='<a password for the demo>' npm run seed -w @invoicedesk/db
```

Then sign in on the web app as `owner@printnsign.example`. Do not seed a database that real businesses use with a password you share widely: the demo owner is a normal account.

## Updating

Push to the branch Render and Vercel watch (normally `main`). Both rebuild on their own; Render applies new migrations during its build. To roll back, redeploy the previous build from each dashboard. A migration that was already applied stays applied: rolling back the code does not undo it, so roll back only to a version that works with the current schema, or restore the database from Neon's history.

## Checklist

- [ ] `DATABASE_URL` and `JWT_SECRET` are set only in the Render dashboard, never committed.
- [ ] `WEB_ORIGIN` on Render matches the web app's URL exactly (scheme and host, no trailing slash).
- [ ] `TRUST_PROXY=1` is set on Render.
- [ ] `https://<api>/api/health` answers `ok` and the web app can create an account.
- [ ] If reminders are on, a test reminder reaches a real inbox (or the log shows it when SMTP is not set).
