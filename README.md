# Al-Wajha Event Rentals – integrated ERP mini-app

**MIS 354 – ERP · "From Silos to Systems"**

Al-Wajha Event Rentals is a fictional Riyadh business that rents chairs, tables, tents, LED screens, sound, lighting, stages and AC units for weddings, conferences, exhibitions and corporate events. It used to run on WhatsApp, an Excel sheet and a paper notebook. That meant double bookings, retyped invoices, forgotten deposits and no view of utilization.

This app replaces those silos with **one shared database** and **event chains**: one user action updates several modules automatically, inside one database transaction.

| Module | What it holds |
|---|---|
| Customers | name, company, phone (05XXXXXXXX), email, city, WhatsApp language (Arabic by default) |
| Equipment | English + Arabic name, category, total qty, daily rate, condition, **live availability** |
| Bookings | customer, event, dates, status (Confirmed → Out → Returned → Closed / Cancelled), items |
| Invoices | subtotal, VAT 15%, damage, total, paid, payment status, deposit and deposit status |
| Logistics | Delivery & setup / Pickup tasks, assigned staff (chosen from active users), status |
| Notifications | WhatsApp messages to customers (Queued / Sent) with a wa.me link |
| Dashboard | live KPIs for the manager |

## The event chains

**Confirm booking** (one form, one transaction; source: `src/services/chain.js` → `confirmBooking`):

1. Checks availability of every item for the chosen dates and rejects the booking if units are short.
2. Saves the booking and its items, which reserves the equipment.
3. Creates the invoice: qty × daily rate × days, plus 15% VAT. The refundable **deposit is 30% of the booking subtotal, rounded to the nearest 10 SAR** (e.g. subtotal 1,550 → 465 → **470 SAR**). Source: `depositFor()` in `src/services/chain.js`.
4. Creates two logistics tasks: Delivery & setup on the start date, Pickup on the end date.
5. Queues a WhatsApp confirmation for the customer, in the customer's language.

**Mark returned** sets the status to Returned and releases the equipment. It also marks the Pickup task Done and records the damage amount:
- Damage of 0: the deposit is **Refunded**.
- Damage above 0: the damage is added to the invoice, paid from the deposit (status **Deducted**), and the rest of the deposit is refunded.

Either way, the customer gets a notification.

Other chained actions:
- **Mark out:** booking goes Out, Delivery task Done, notification queued. Marking a Delivery task Done on the Logistics page runs the same chain.
- **Record payment:** updates the invoice and payment status, and queues a receipt notification.
- **Cancel:** releases the equipment, cancels open tasks, refunds the deposit and queues a notification.
- **Close:** only allowed when the booking is Returned and the invoice is fully paid.

The seed data is generated **through the same chain functions**, so it is always consistent. See [docs/integration-map.md](docs/integration-map.md) and [docs/data-model.md](docs/data-model.md).

## Accounts (seeded)

| Username | Password (default) | Role |
|---|---|---|
| instructor | `Instructor@354` | manager |
| manager | `Manager@354` | manager |
| staff | `Staff@354` | staff (Majed, warehouse) |
| faisal | `Staff@354` | staff (driver) |
| ahmed | `Staff@354` | staff, **deactivated** (shows that inactive users cannot sign in) |

Passwords are hashed with bcrypt. You can override them with `SEED_INSTRUCTOR_PASSWORD`, `SEED_MANAGER_PASSWORD` and `SEED_STAFF_PASSWORD` before seeding.

- **Manager:** everything, including the dashboard, invoices and payments, equipment prices, CSV export and import, and users.
- **Staff:** customers, creating bookings, logistics, mark out / returned, and notifications. Manager pages are hidden from the menu **and** return HTTP 403 on the server. On a booking page staff see only "Invoice created" and its payment status: prices, totals, payments and deposit figures are removed on the server before the page is rendered, and amounts in the WhatsApp texts are masked.
- The manager can deactivate and reactivate accounts on the Users page. A deactivated user cannot sign in and is not offered in the logistics staff dropdown.

## Arabic / English

Use the **EN | عربي** switch at the top of every page, including the login page. Arabic switches the whole layout to right-to-left: the sidebar moves to the right, and dates use Arabic month names. Amounts show as `1,250.00 ر.س` in Arabic and `SAR 1,250.00` in English. The choice is stored in a `lang` cookie.

- Translations live in `src/i18n/ar.js`, keyed by the English text.
- Messages that contain values (for example the "not enough units" error) are built with `L('template {x}', params)`, so they are translated when they are displayed.
- `node scripts/check-i18n.js` lists any UI text that has no Arabic translation yet (currently 0).
- Equipment has an English and an Arabic name (`name`, `name_ar`); lists, the booking form, invoices, the dashboard and WhatsApp texts show the name in the reader's language.
- Customer WhatsApp messages (confirmation, delivery, payment, return, cancellation) are written in **Arabic by default**, or English when the customer's WhatsApp language is English. Each one starts with the booking number and uses exact amounts such as `5,865.00 ر.س`.
- CSV headers stay in English for Excel; the bookings and utilization exports add Arabic name columns.

## Layout

There is a sidebar with grouped navigation, and on small screens it collapses behind a menu button. The top bar has the language switch and a "New booking" button. The detail pages have a **side panel**:
- **Dashboard:** today's agenda and the latest bookings.
- **Booking:** a status stepper, the actions, the invoice and the customer.
- **New booking:** a live quote and the chain steps.
- **Invoice:** the amounts and a payment form.
- **Customer and import pages:** the customer's details, or the CSV file rules.

The dashboard has six KPI tiles, each with its value, a change vs last month and a small trend line. KPI money is shown without halalas (e.g. `159,275 ر.س`) and the number shrinks to fit its tile instead of wrapping. Below them:
- a **revenue by month** chart with stacked collected and outstanding amounts, a 6/12-month switch and a data table;
- an **equipment utilization heatmap** of categories × the next 14 days;
- **top equipment by revenue**;
- bookings by status;
- the low-availability list.

Every chart has hover/keyboard tooltips and is built in plain HTML/CSS/SVG, with no chart library.

## Brand

The brand kit is in `public/brand/` (see `public/brand/BRAND.md`). `brand.css` is loaded **after** `style.css` and is the only place colours, radii, shadows and fonts are defined. `style.css` uses only those variables, so changing a colour means editing `brand.css` and nothing else. The fonts are Readex Pro for headings, KPI numbers and buttons, and Tajawal for body text, both from Google Fonts. The mark is used as the favicon and in the sidebar, and the lockup appears on the login page and at the top of every invoice.

## Tech

Node.js, Express, EJS (server-rendered) and plain CSS. Data goes through Knex: **PostgreSQL when `DATABASE_URL` is set**, otherwise a local **SQLite** file (`data/alwajha.sqlite3`). Both use the same migration and seed. Logins use express-session, with sessions stored in the database, and bcrypt.

## Run locally

Requirements: Node.js 20+ (Replit uses Node 20; also tested on Node 26) and npm.

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm run reset               # create tables + load demo data
npm start                   # http://localhost:3000
```

| Script | What it does |
|---|---|
| `npm start` | starts the server (also runs pending migrations; seeds automatically if the DB is empty) |
| `npm run migrate` | apply migrations |
| `npm run seed` | wipe data and load the demo data again |
| `npm run reset` | roll back all migrations, migrate, seed (clean slate) |
| `npm run dev` | start with auto-restart on file changes |

Demo data is **relative to the day you seed**: closed bookings over the last five months, bookings out today, and confirmed bookings this week and the following weeks. Run `npm run reset` again before grading or a presentation to get fresh "today / this week" numbers. All seed bookings are created through the same chain functions as the UI.

## Put it on GitHub

```bash
git add -A
git commit -m "Al-Wajha Event Rentals ERP"
git branch -M main
git remote add origin https://github.com/<your-user>/al-wajha-event-rentals.git
git push -u origin main
```

## Replit: exact steps

1. **Import from GitHub:** on replit.com click **Create App** → **Import from GitHub** → pick the repository. Replit reads `.replit` (`run = "npm start"`, Node.js 20 + PostgreSQL 16 modules).
2. **Add PostgreSQL:** open the **Database** tool → **Create a database** (PostgreSQL). Replit adds the `DATABASE_URL` secret automatically. Without it the app would fall back to SQLite, so check that the start-up log says `(database: pg)`.
3. **Set Secrets** (the padlock "Secrets" tool):
   - `SESSION_SECRET`: a long random string (required)
   - optional: `SEED_INSTRUCTOR_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_STAFF_PASSWORD`, `APP_TIMEZONE` (default `Asia/Riyadh`)
   - only if your Postgres needs it and the URL has no `sslmode`: `DATABASE_SSL=true`
4. Open the **Shell** and run:
   ```bash
   npm install
   npm run reset
   ```
   `npm run reset` drops and recreates every table, then loads the demo data relative to today. (`npm start` also applies pending migrations, and seeds automatically if the database is empty.)
5. Click **Run**. The app listens on `process.env.PORT || 3000` on host `0.0.0.0`.
6. **Login inside the Replit preview:** the preview is an iframe, so on Replit the cookie is set to `SameSite=None; Secure` automatically (detected through `REPL_ID`). If login still does not stick, open the app in a new browser tab using the "open in new tab" icon.

## Deploy on Replit

1. Click **Deploy**, then **Autoscale** (or Reserved VM). The build and run commands come from `.replit` (`npm start`).
2. In the deployment settings, make sure the same secrets exist (`SESSION_SECRET`, `DATABASE_URL`). Sessions are stored in Postgres, so they work across instances.
3. Deploy, then open the `.replit.app` URL and log in as `instructor`.

## Project structure

```
src/
  server.js            start-up: migrate, auto-seed if empty, listen
  app.js               express setup, sessions, routes
  db.js                shared Knex instance (pg or sqlite)
  services/chain.js    THE EVENT CHAINS (confirm, out, return, cancel, pay, close)
  services/availability.js  per-day availability, low-stock
  services/dashboard.js     live KPIs
  routes/              one router per module
  utils/               dates, money format, phone/WhatsApp, CSV, icons
  i18n/                English/Arabic translation (ar.js dictionary)
migrations/            schema (one migration)
seeds/                 demo data built through the chain functions
views/                 EJS pages
samples/               CSV with good and bad rows for the import test
docs/                  data model + integration map
TESTS.md               test cases with actual results
scripts/acceptance-tests.js  runs every TESTS.md case over HTTP
scripts/screenshots.js       Playwright screenshots into evidence/
```

## CSV

- **Exports** (manager, Exports menu): invoices, bookings, equipment utilization, and the equipment catalogue (same columns as the import file). They are UTF-8 with a BOM, so Arabic names open correctly in Excel. Phones are written as `+966 5x xxx xxxx` so Excel keeps them as text.
- **Import** (manager, Equipment, Import CSV): header `name,name_ar,category,total_qty,daily_rate,condition_notes` (`name_ar` optional; an old `deposit_per_unit` column is accepted and ignored). Every row is validated, and you get a summary of the rows added and rejected. Try `samples/equipment-import-with-bad-rows.csv` (3 good rows, 3 bad).

## Notes and limitations (course project)

- Payments are recorded by hand. There is no payment gateway.
- WhatsApp sending uses `wa.me` links, which open WhatsApp with the message pre-filled. There is no WhatsApp Business API.
- Booking days are inclusive: 12 to 13 December is 2 rental days.
- The app has no CSRF tokens. Cookies are `SameSite=Lax` locally. Add CSRF protection before any real use.
- All data is synthetic. Emails use `example.com`.
