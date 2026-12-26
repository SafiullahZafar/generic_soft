# Point of Sale

A responsive point-of-sale and store-operations app built with Next.js App Router, TypeScript, Tailwind CSS, Recharts, Prisma, and MySQL. Business data is loaded from MySQL; the app does not show demo data when disconnected. Visitors can try it in a private demo shop without an account.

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
| Raw materials, Recipes (cooking shops only) | `/raw-materials`, `/recipes` |
| Profit | `/profit` |
| Accounts, Demo users, Activity log (super admin only) | `/accounts`, `/demo-users`, `/activity` |
| Demo (public) | `/demo` |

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

After pulling code that contains a new migration, stop the server and run, in this order: `npm run db:backup`, `npm run db:migrate:deploy`, and, when the accounts below are new to the database, `npm run db:seed:accounts`. **Do not start the server against an older database schema.**

### Release checklist

- [ ] Before deploying to any client, run `npm run test:db` once with `DATABASE_URL_TEST` pointing to a real MySQL 8.0+ database. Local MariaDB 10.4 testing does not replace this check.

The seed creates `admin@northstar.local`, `manager@northstar.local`, and `cashier@northstar.local`, using the corresponding password values from `.env`. Seeding stops with an error if any password is missing or shorter than 12 characters. These sample accounts and sample records are for local development; change or remove them before deployment.

It also creates `ahmad@gmail.com` (a normal Admin of the main shop, password `SEED_AHMAD_PASSWORD`) and the super admin (`SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`). To add only these two to a database that is already in use, run `npm run db:seed:accounts`; unlike `db:seed`, it changes no stock, settings, or other accounts. Ahmad is created once and never overwritten, so edits made in the app stay. The super admin's email and password are set from `.env` each time.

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

### Mart and cooking shops

- **Business type:** the super admin chooses Mart or Cooking when adding an account, and can change it on the account's page. It belongs to the shop, so it counts for everyone in it. Changing it removes no data.
- **Raw materials (cooking):** each purchase is kept with its date, quantity, and price. The cost of a material is the weighted average of what is in stock and what was just bought. Waste and stock counts are recorded too. A wrong entry can be removed.
- **Recipes (cooking):** a recipe lists the raw materials for a number of units. Its cost follows the current average prices. Selling a dish takes the materials out of stock and saves the cost of that day with the sale. Stock counts may go below zero, so the counter is never blocked. Ready-made goods can be sold next to dishes.
- **Raw material use (cooking):** below the business type, the super admin chooses *Exact* or *Average*. *Exact* uses the amounts typed in each recipe. *Average* is for owners who do not know them: a recipe only needs the names of its raw materials.
  - The owner enters what they buy and presses **Finished** on the Raw materials page (or says "chicken finished") when it runs out, or says how much is left. What was used since the last time, divided by the dishes sold in that time, is what one dish takes.
  - The average covers the finished periods of the last 90 days, and always at least the last three. It is used from the first finished period on, and is worked out again after each one. From then on every sale takes that amount out of stock and costs the dish with it.
  - Dishes that share a raw material split it equally, unless the recipe says one takes more (for example 2 times).
  - Before a material is finished once, its cost is missing from the profit, and the Profit page says so. Afterwards the real cost is added to the dishes sold in that period. Real use is never shown as a loss; waste entered by hand is.
  - If new stock is bought after the average says the old one ran out, the old period closes by itself. A wrong period can be removed under Prices.
  - Switching back to *Exact* restores the typed amounts. An amount that was never typed keeps its average.
- **Refunds:** ready-made goods go back into stock. A refunded dish is already cooked, so its cost stays a loss. Deleting an order, or undoing it by voice, does return its raw materials.
- **Mart costs:** receiving a purchase sets a product's cost to the weighted average of old and new stock. The Profit page shows each earlier purchase price.
- **Profit:** sales without tax, less the cost of what was sold, less waste, less expenses. It is shown per product and in total for any period.
- **Photos:** products can have a photo, which the browser shrinks before upload. It is stored in the database and served only to the same shop.

### Demo, super admin, and command limits

- **Demo:** "Mart demo" and "Kitchen demo" on the sign-in page and on `/demo` open a private shop of that kind with a few samples, named `demo_1`, `demo_2`, and so on. A signed cookie remembers the browser for a year, so closing it or signing out continues the same demo and the same command count. Clearing cookies or using a private window starts a new demo; one network can start at most 10 per day.
- **Private data:** every shop table has a `shopId`. `requireRole()` returns a database client (`shopDb`) that adds the caller's shop to every query. Request code must use that client and never the plain `prisma` client for shop data. The main shop is `main`; demo users can never create sign-in accounts.
- **Super admin pages:** Accounts and Demo users list everyone with search and filters, and show who is live and how many commands are used. The Activity log lists visits with time, device, and number of commands, for everyone or one user. On a user's own page the super admin can edit the name, email, and password, choose which parts of the software are available, set the voice and text limits, choose or change the shop, send a message that appears only to that user, switch the login off, or delete it. An account with sales history is switched off instead of deleted, so the records stay complete.
- **Accounts and shops:** only the super admin can add, edit, or delete accounts; there is no Users page for other admins. A new Admin gets an empty private shop by default, while Managers and Cashiers join an existing one. Accounts in the same shop share all its data. Moving an account to another shop signs it out and leaves its earlier records in the old shop. The super admin can switch their own shop the same way to look into any shop.
- **Limits:** voice and typed commands are counted separately over the last 60 minutes. A demo user gets 4 of each by default; the default and each user's own limit is a number (0 means none) or unlimited. Commands that fail because the voice service is down are not counted.

### Voice assistant configuration and operation

Voice is disabled unless `VOICE_ENABLED=true` and all of `VOICE_BRAIN_URL`, `VOICE_BRAIN_KEY`, and `VOICE_CLIENT_ID` are configured on the server. The browser only calls this POS app's `/api/voice/*` routes; it never receives the internal key or client ID. Audio is forwarded with `language="auto"`, so Urdu, English, and mixed speech are each heard as spoken. The UI offers English and Urdu, with RTL layout and a locally bundled Noto Naskh Arabic font for Urdu.

Recording ends by itself about 1.6 seconds after the user stops speaking (60 seconds at most); if nobody speaks for 8 seconds it is discarded. The user can also type a request of up to 500 characters. The app validates the voice-brain response, resolves names and products, and stores a five-minute draft; and **clear requests are saved at once** while "Save clear commands without asking" is on (the default; stored per browser). Turn it off to review every request. Ambiguous matches, missing details, price overrides, unit conversions, low confidence, and any number that was not actually spoken always open the review form first. `check_balance`, `check_stock`, `daily_summary`, `report`, and `open_page` are read-only. Voice can also add or remove stock and change selling prices (Admins and Managers). New products can be added by voice with a name, price, cost, opening stock, unit, and category. Active product and raw material names (never customers or prices) are sent with each command so misspelled or Urdu names map to real products. Refunds and deletions always ask first and cannot be undone (an archived customer can). Other voice-created records can be undone by the confirming user for two minutes; afterward the normal permission-controlled workflows apply.

Voice and typed commands cover every page. In both kinds of shop: open any page the user may see; ask about profit, sales, best sellers, expenses, purchases, low stock, earlier buying prices, and what customers and suppliers owe; buy goods with or without a supplier, receive ordered goods, pay a supplier; add suppliers and categories; set a counted stock; write off damaged, expired, or lost goods as a loss; sell with a discount or by card; refund a bill; change names, phone numbers, costs, low-stock alerts, currency, or tax; and delete records. In cooking shops also: make or change a recipe, add and buy raw materials, record waste, and ask what a dish costs. A raw material that is new is created from the form. Accounts, passwords, photos, and purchase returns are only changed on their pages. These commands use the same services as the pages (`src/server/voice/shop-actions.ts` for changes, `src/server/voice/answers.ts` for questions), so the same rules and permissions apply.

One command may hold several tasks, for example "sell 3 cola, add 5 in stock and print the bill". They are done in the order spoken. Clear steps are saved at once; a step that is unclear or fails pauses the command and shows its form, and cancelling that form skips the steps after it. One Undo reverses every saved step, newest first. Only the first call uses AI; `/api/voice/next` prepares the later steps. "Print the bill" opens the user's latest completed order and the browser's print dialog.

Audio is limited by `VOICE_MAX_AUDIO_BYTES` (default 1,000,000 bytes) and accepted types are WebM, Ogg, MP4/M4A, MP3, and WAV. Audio and transcripts are not stored. When "Speak replies" is on, Urdu replies are read by voice-brain (`TTS_ENABLED=true` there), falling back to the browser's own voice. Draft payload and edit-audit data are set to NULL after 24 hours; run the cleanup script hourly, for example:

```cron
0 * * * * cd /srv/generic_soft && /usr/bin/node scripts/purge-voice-drafts.mjs
```

Set `VOICE_MAX_AMOUNT` (default `200000`), `VOICE_MAX_PER_MINUTE` (default `15`), and `VOICE_MAX_PER_HOUR` (default `120`) to tune server-side limits. These limits count spoken or typed commands, not confirmations. The hourly value applies separately to voice and typed commands of accounts without a limit of their own; the per-minute value applies to everyone. The per-user rate limit is stored in the database and works across app instances. Production voice-brain URLs must use HTTPS unless the service uses a private network address; a local VPS deployment can run voice-brain on `127.0.0.1:8001`.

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
| `npm run db:seed` | Seed sample catalog and operations data (resets sample stock and passwords) |
| `npm run db:seed:accounts` | Add only Ahmad and the super admin |

## REST API

All business endpoints require the HTTP-only session cookie created by login. Inputs are validated with Zod; administrative and operational routes enforce role permissions server-side.

| Routes | Purpose |
| --- | --- |
| `/api/auth/login`, `/api/auth/logout` | Create and clear the session |
| `/api/auth/demo` | Open this browser's demo shop (`type`: `MART` or `KITCHEN`) |
| `/api/materials`, `/api/materials/[id]` | Raw materials |
| `/api/materials/buy` | Save a day's buying |
| `/api/materials/[id]/entries` | Price history, waste, and counts |
| `/api/dishes`, `/api/dishes/[id]` | Recipes |
| `/api/products/[id]/photo`, `/api/products/[id]/prices` | Product photo and earlier purchase prices |
| `/api/presence` | Live status and messages for the signed-in user |
| `/api/control/accounts`, `/api/control/accounts/:id`, `/api/control/settings`, `/api/control/messages`, `/api/control/visits` | Super admin only: accounts, limits, access, messages, and the activity log |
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

Voice roles follow the existing permission helper: Cashiers may create bills, credit sales, and receive payments, and may query balances, stock, and daily summaries. Managers and Admins may also create expenses, customers, and products, adjust stock, change prices, and use every other voice command their role and features allow; shop settings are for Admins. The system keeps only draft status, action, result reference, and timestamps after the 24-hour payload purge.

Sales, purchase receiving, stock adjustments, refunds, and purchase returns use Prisma transactions so related stock and financial records succeed or roll back together. The schema and sample data are in `prisma/schema.prisma` and `prisma/seed.ts`. Tailwind v4 defines the single accent token in `src/app/globals.css`.
