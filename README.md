# Point of Sale

A responsive point-of-sale and store-operations app built with Next.js App Router, TypeScript, Tailwind CSS, Recharts, Prisma, and MySQL. Business data is loaded from MySQL; the app does not show demo data when disconnected.

## App routes

Each sidebar module has a direct URL and its own App Router `page.tsx` entry:

| Page | Route |
| --- | --- |
| Sign in | `/login` |
| Dashboard | `/dashboard` |
| Sales | `/sales` |
| Customers | `/customers` |
| Products | `/products` |
| Categories | `/categories` |
| Orders | `/orders` |
| Inventory | `/inventory` |
| Purchases | `/purchases` |
| Suppliers | `/suppliers` |
| Expenses | `/expenses` |
| Reports | `/reports` |
| Settings | `/settings` |
| Users | `/users` |

The root route (`/`) sends signed-out visitors to `/login` and signed-in users to `/dashboard`. Role restrictions apply to direct navigation as well as the sidebar.

Successful sign-in sessions last 30 days. Signing out clears the session immediately; signing in again starts a fresh 30-day session.

## Requirements

- Node.js 20.9 or later
- MySQL 8.0 or later for deployment (local development and tests also support MariaDB 10.4)

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the database:

   ```sql
   CREATE DATABASE pos_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```

3. Copy `.env.example` to `.env`. Set `DATABASE_URL` to your MySQL connection string, `AUTH_SECRET` to a unique random value of at least 32 characters, and each seed password to a unique value of at least 12 characters. The example URL is:

   ```text
   mysql://user:password@localhost:3306/pos_db
   ```

4. Generate the Prisma client, create tables, and seed sample products, sales, users, suppliers, purchases, stock movements, expenses, and settings:

   ```bash
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

5. Start the development server and open [http://localhost:3000](http://localhost:3000):

   ```bash
   npm run dev
   ```

### Tests

Set `DATABASE_URL_TEST` in `.env.local` to a separate local MariaDB 10.4 database whose name ends in `_test` (for example `pos_db_test`). The current local test server is MariaDB 10.4.32, which is end of life. The test database must differ from `DATABASE_URL`; the harness checks both URLs, verifies the server version, and prints only the server type and version.

```bash
npm test
npm run test:db
```

`npm test` runs pure unit tests. `npm run test:db` first resets only the guarded test database with `prisma migrate reset --force --skip-seed`, verifies that the Decimal and customer-credit migrations preserve legacy totals and report results, then runs database tests. It never uses `db push` and does not use Docker. If Prisma reports a missing shadow-database privilege, use the exact privilege named by that error; no bypass is configured.

### Database backups

Prisma Migrate manages schema changes, not data backups. Create a consistent logical JSON export of the development database with `npm run db:backup`; the script verifies that `DATABASE_URL` is distinct from the `_test` database and writes a timestamped snapshot plus a SHA-256 sidecar under the git-ignored `backups/` directory. Its output includes file size, hash, per-table counts, and numeric totals. Run `npm run db:backup:verify` or `node scripts/database-backup.mjs verify "backups\\<backup-file>.json"` to re-read and verify a snapshot. The export includes all current tables and password hashes. The logo is stored in the database as a base64 data URL in `settings.logoUrl`, and receipt data is stored in `expenses.receiptUrl`; this app has no user-uploaded files written under `public/` or a local uploads directory. The checked-in `public/` assets are static site icons and should be preserved with the source repository.

To restore to a fresh database using the current schema, create an empty database whose name ends in `_restore`, set `DATABASE_URL_RESTORE` to it, then run `node scripts/database-backup.mjs restore "backups\\<backup-file>.json"`. For rollback, do **not** restore into the migrated database: create a different empty `_restore` database and run `node scripts/database-backup.mjs restore-old "backups\\<backup-file>.json"`. That command builds the pre-Phase 0 schema from `prisma/rollback/phase0-old/migrations`, restores compatible data, and checks its totals. It refuses to roll back if Phase 1 customer/credit records or other non-POS records would be lost. Only after it passes, point `DATABASE_URL` to that new restore database. MySQL must already have the empty target database; Prisma Migrate creates its tables but does not create the database itself. No `mysql` or `mysqldump` command is used. Keep backup files private; they contain password hashes and store data.

For a confirmed development migration, use `npm run db:migrate:deploy`. It displays the target host and database name, requires typing the name exactly, and refuses to proceed without a matching SHA-256-verified backup from the last 24 hours. It checks totals after migration, then runs `prisma generate` and `prisma migrate status`. Do not use this command until the backup is complete and you explicitly approve the migration.

To compare the real backup against the old and Phase 0 schemas using only the guarded test database, run `npm run db:rehearse -- "backups\\<backup-file>.json"`. The rehearsal resets only `DATABASE_URL_TEST`, applies the pre-Phase 0 migrations, restores the backup there, runs Phase 0 migrations, and compares totals and report queries. It never uses `DATABASE_URL` for connections.

The customer-credit migration is applied to the current development database. The voice-support migration is still pending there, while the generated Prisma client matches the new schema. **Do not start the dev server against the old development schema.** Finish the guarded backup-and-migration procedure above, verify its totals and migration status, and only then start the server.

### Release checklist

- [ ] Before deploying to any client, run `npm run test:db` once with `DATABASE_URL_TEST` pointing to a real MySQL 8.0+ database. Local MariaDB 10.4 testing does not replace this check.

The seed creates `admin@northstar.local`, `manager@northstar.local`, and `cashier@northstar.local`, using the corresponding password values from `.env`. Seeding stops with an error if any password is missing or shorter than 12 characters. These sample accounts and sample records are for local development; change or remove them before deployment.

## Features

- **Sales / POS:** searchable product grid, cart quantities, discounts, configurable tax, cash/card payments, printed receipts, and transactional order and stock updates.
- **Customers and credit:** customer directory, aliases, opening balances, signed ledger, customer payments, credit sales, and receivables reporting.
- **Products:** create, edit, archive, category filtering, search, price/cost, reorder levels, stock status, and kilogram/piece/liter base units.
- **Orders:** order history, details, CSV export, refunds, and inventory restoration.
- **Inventory:** valuation, reorder alerts, reasoned stock adjustments, and movement audit log.
- **Purchases and suppliers:** supplier directory and balances, purchase creation/editing, receiving, cancellation, returns, and supplier payment tracking.
- **Expenses:** expense and category management, receipt uploads, monthly recurring entries, and date/category filtering.
- **Reports:** sales, purchasing, supplier balances, expenses, stock valuation, and profit and loss, with CSV export and print-to-PDF.
- **Business settings:** business identity, address, phone, currency, tax rate, and logo; logo appears in the sidebar, printed receipts, and printable reports.
- **Role-based access:** Admin, Manager, and Cashier menus and API permissions. Managers can manage operations and reports but cannot access Settings or user administration.
- **Responsive UI:** dark scrollable desktop sidebar and fixed mobile bottom navigation with the lime accent `#D2FF4C`.
- **Voice assistant:** server-side voice-brain gateway, review-before-save drafts, Urdu voice capture and customer matching, and time-limited undo for voice-created records.

### Voice assistant configuration and operation

Voice is disabled unless `VOICE_ENABLED=true` and all of `VOICE_BRAIN_URL`, `VOICE_BRAIN_KEY`, and `VOICE_CLIENT_ID` are configured on the server. The browser only calls this POS app's `/api/voice/*` routes; it never receives the internal key or client ID. Audio is forwarded with `language="auto"`, so Urdu, English, and mixed speech are each heard as spoken. The UI offers English and Urdu, with RTL layout and a locally bundled Noto Naskh Arabic font for Urdu.

Recording ends by itself about 1.6 seconds after the user stops speaking (60 seconds at most); if nobody speaks for 8 seconds it is discarded. The user can also type a request of up to 500 characters. The app validates the voice-brain response, resolves names and products, and stores a five-minute draft; and **clear requests are saved at once** while "Save clear commands without asking" is on (the default; stored per browser). Turn it off to review every request. Ambiguous matches, missing details, price overrides, unit conversions, low confidence, and any number that was not actually spoken always open the review form first. `check_balance`, `check_stock`, and `daily_summary` are read-only. Voice can also add or remove stock and change selling prices (Admins and Managers). New products can be added by voice with a name, price, cost, opening stock, unit, and category. Active product names (never customers or prices) are sent with each command so misspelled or Urdu names map to real products. Voice cannot issue refunds or delete records. Voice-created records can be undone by the confirming user for two minutes after an explicit confirmation; afterward the normal permission-controlled workflows apply.

One command may hold several tasks, for example "sell 3 cola, add 5 in stock and print the bill". They are done in the order spoken. Clear steps are saved at once; a step that is unclear or fails pauses the command and shows its form, and cancelling that form skips the steps after it. One Undo reverses every saved step, newest first. Only the first call uses AI; `/api/voice/next` prepares the later steps. "Print the bill" opens the user's latest completed order and the browser's print dialog.

Audio is limited by `VOICE_MAX_AUDIO_BYTES` (default 1,000,000 bytes) and accepted types are WebM, Ogg, MP4/M4A, MP3, and WAV. Audio and transcripts are not stored. When "Speak replies" is on, Urdu replies are read by voice-brain (`TTS_ENABLED=true` there), falling back to the browser's own voice. Draft payload and edit-audit data are set to NULL after 24 hours; run the cleanup script hourly, for example:

```cron
0 * * * * cd /srv/generic_soft && /usr/bin/node scripts/purge-voice-drafts.mjs
```

Set `VOICE_MAX_AMOUNT` (default `200000`), `VOICE_MAX_PER_MINUTE` (default `15`), and `VOICE_MAX_PER_HOUR` (default `120`) to tune server-side limits. These limits count spoken or typed commands, not confirmations. The per-user rate limit is stored in the database and works across app instances. Production voice-brain URLs must use HTTPS unless the service uses a private network address; a local VPS deployment can run voice-brain on `127.0.0.1:8001`.

For VPS deployment, run the POS app and MySQL on the server, run voice-brain bound to `127.0.0.1` (not a public interface), and put the POS app behind a reverse proxy that terminates HTTPS. Configure the voice environment variables in the server's environment, keep `VOICE_BRAIN_KEY` private, and leave voice disabled until connectivity and permissions have been tested.

## Available scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Run the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Type-check the project |
| `npm test` | Run guarded pure unit tests |
| `npm run test:db` | Reset the separate `_test` database using migrations and run DB tests |
| `npm run db:backup` | Write a timestamped, hashed logical backup of the development database |
| `npm run db:backup:verify` | Verify the newest recent backup's JSON, hash, counts, and totals |
| `npm run db:rehearse -- <backup-file>` | Rehearse pre-Phase 0 and Phase 0 migrations on the guarded `_test` database |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create or apply a development migration |
| `npm run db:migrate:deploy` | Apply pending development migrations with a test-database safety guard |
| `npm run db:seed` | Seed sample catalog and operations data |

## REST API

All business endpoints require the HTTP-only session cookie created by login. Inputs are validated with Zod; administrative and operational routes enforce role permissions server-side.

| Routes | Purpose |
| --- | --- |
| `/api/auth/login`, `/api/auth/logout` | Create and clear the session |
| `/api/products` and `/api/products/:id` | Product catalog |
| `/api/orders` and `/api/orders/:id` | Sales, refunds, and order management |
| `/api/customers`, `/api/customers/:id`, `/api/customers/:id/payments` | Customers, ledger balances, archival, and payments |
| `/api/inventory`, `/api/inventory/adjustments` | Inventory view and transactional adjustments |
| `/api/suppliers`, `/api/suppliers/:id`, `/api/suppliers/:id/payments` | Supplier records and payments |
| `/api/purchases`, `/api/purchases/:id`, `/api/purchases/:id/receive`, `/api/purchases/:id/return`, `/api/purchases/:id/cancel` | Purchase lifecycle and stock receiving/returns |
| `/api/expenses`, `/api/expenses/:id`, `/api/expense-categories` | Expenses, recurring entries, and categories |
| `/api/settings` | Authenticated business settings; only Admin can update them |
| `/logo` | Public image response for the saved business logo |
| `/api/reports?from=...&to=...` | Sales, purchasing, supplier, expense, valuation, and P&L data |
| `/api/reports/receivables` | Customer balances and receivables |
| `/api/voice/command`, `/api/voice/next`, `/api/voice/confirm`, `/api/voice/cancel`, `/api/voice/read`, `/api/voice/undo`, `/api/voice/speak`, `/api/voice/status` | Authenticated voice gateway, review drafts, read-only queries, and undo |

Voice roles follow the existing permission helper: Cashiers may create bills, credit sales, and receive payments, and may query balances, stock, and daily summaries. Managers and Admins may also create expenses, customers, and products, adjust stock, and change prices. The system keeps only draft status, action, result reference, and timestamps after the 24-hour payload purge.

Sales, purchase receiving, stock adjustments, refunds, and purchase returns use Prisma transactions so related stock and financial records succeed or roll back together. The schema and sample data are in `prisma/schema.prisma` and `prisma/seed.ts`. Tailwind v4 defines the single accent token in `src/app/globals.css`.
