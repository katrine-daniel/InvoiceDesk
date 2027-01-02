# Demo data

There are two ways to look around InvoiceDesk without entering real invoices.

## 1. Demo mode of the web app (no database)

Start the web app without `INVOICEDESK_API_URL`:

```bash
npm run build
npm start -w @invoicedesk/web   # http://localhost:3000
```

The dashboard and invoice list then show a built-in fictional business and say so on the page. Search, status tabs, date filters and pages work; creating or changing anything needs the API. The same happens when the API cannot be reached.

## 2. The demo business in the database (seed)

The seed adds a fictional print shop to any InvoiceDesk database, so the whole app (sign-in, invoices, payments, reminders, reports) can be tried with realistic data.

```bash
npm run build -w @invoicedesk/shared && npm run build -w @invoicedesk/db
npm run migrate:deploy -w @invoicedesk/db
DEMO_PASSWORD='choose-a-password-1' npm run seed -w @invoicedesk/db
```

`DATABASE_URL` must be set (see [environment.md](environment.md)). Then sign in as **`owner@printnsign.example`** with the password you chose. The password must be 8–72 bytes with a letter and a digit. None is stored in the repository: without `DEMO_PASSWORD` the demo owner is created without a password and cannot sign in.

### What it creates

**Print N Sign Studio (demo)** in Haryana (state code `06`, GSTIN `06AAAAA0000A1Z5`, invoice prefix `PNS`), owned by _Demo Owner_.

Customers:

| Customer         | State      | Contact        | Tax on their invoices |
| ---------------- | ---------- | -------------- | --------------------- |
| Sharma Traders   | 06 Haryana | email, address | CGST + SGST           |
| Gupta Hardware   | 06 Haryana | phone          | CGST + SGST           |
| Delhi Bakers Co. | 07 Delhi   | email          | IGST (inter-state)    |
| Mehta Clinic     | 06 Haryana | phone          | CGST + SGST           |

Products and services in the catalogue, to pick on the invoice form (prices before GST, all at 18%):

| Product                     | Kind    | HSN/SAC | Price            |
| --------------------------- | ------- | ------- | ---------------- |
| Flex banner printing        | goods   | 4911    | ₹25 per sq ft    |
| Visiting cards (box of 100) | goods   | 4911    | ₹450 per box     |
| Acrylic sign board          | goods   | 3926    | ₹3,500 per piece |
| Graphic design              | service | 998391  | ₹800 per hour    |
| Sign installation           | service | 998729  | ₹1,500           |

Expenses of the last three months (dates counted back from the day you seed): rent of ₹18,000 each month, two electricity bills, fuel, a software subscription and printer paper, so the dashboard's expenses panel has something to show.

Invoices (dates are counted from the day you seed, so every status is always present):

| Number   | Customer         | Issued      | Status on the seed day    | Shows                                     |
| -------- | ---------------- | ----------- | ------------------------- | ----------------------------------------- |
| PNS-0001 | Sharma Traders   | 60 days ago | Paid (UPI)                | A fully paid invoice                      |
| PNS-0002 | Gupta Hardware   | 40 days ago | Overdue by 25 days        | Two GST rates (18 % and 12 %) on one bill |
| PNS-0003 | Delhi Bakers Co. | 30 days ago | Partially paid, due today | IGST and a fractional quantity (42.5)     |
| PNS-0004 | Mehta Clinic     | 10 days ago | Due in 5 days             | An invoice not yet due                    |
| PNS-0005 | Sharma Traders   | 5 days ago  | Due in 25 days            | A line discount and 5 % GST               |
| PNS-0006 | Gupta Hardware   | 2 days ago  | Partially paid (cash)     | A part payment                            |
| PNS-0007 | Delhi Bakers Co. | Today       | Draft                     | An invoice that can still be edited       |

As the days pass, the statuses move on by themselves (status is worked out from the dates and payments, never stored), so an old demo database gathers more overdue invoices. Seed again to reset it.

The seed does not add vendor bills, bank statements or reminders already sent: upload the fictional bill PDF that `node scripts/sample-bill.mjs` writes, import a bank CSV, or use **Send … reminders now** on the Reminders page to try those.

### Running it again

Seeding is safe to repeat: it first deletes the business named _Print N Sign Studio (demo)_ (with its users, customers, products, invoices, payments and expenses) and creates it again. No other business is touched, so a demo can live in the same database as real accounts. Do not share the demo password widely on such a database: the demo owner is an ordinary owner account of its own business.
