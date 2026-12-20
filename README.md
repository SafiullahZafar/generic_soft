# Point of Sale

A responsive point-of-sale and store-operations app built with Next.js App Router, TypeScript, Tailwind CSS, Recharts, Prisma, and MySQL. Business data is loaded from MySQL; the app does not show demo data when disconnected.

## App routes

Each sidebar module has a direct URL and its own App Router `page.tsx` entry:

| Page | Route |
| --- | --- |
| Sign in | `/login` |
| Dashboard | `/dashboard` |
| Sales | `/sales` |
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
- MySQL 8.0 or later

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

The seed creates `admin@northstar.local`, `manager@northstar.local`, and `cashier@northstar.local`, using the corresponding password values from `.env`. Seeding stops with an error if any password is missing or shorter than 12 characters. These sample accounts and sample records are for local development; change or remove them before deployment.

## Features

- **Sales / POS:** searchable product grid, cart quantities, discounts, configurable tax, cash/card payments, printed receipts, and transactional order and stock updates.
- **Products:** create, edit, archive, category filtering, search, price/cost, reorder levels, and stock status.
- **Orders:** order history, details, CSV export, refunds, and inventory restoration.
- **Inventory:** valuation, reorder alerts, reasoned stock adjustments, and movement audit log.
- **Purchases and suppliers:** supplier directory and balances, purchase creation/editing, receiving, cancellation, returns, and supplier payment tracking.
- **Expenses:** expense and category management, receipt uploads, monthly recurring entries, and date/category filtering.
- **Reports:** sales, purchasing, supplier balances, expenses, stock valuation, and profit and loss, with CSV export and print-to-PDF.
- **Business settings:** business identity, address, phone, currency, tax rate, and logo; logo appears in the sidebar, printed receipts, and printable reports.
- **Role-based access:** Admin, Manager, and Cashier menus and API permissions. Managers can manage operations and reports but cannot access Settings or user administration.
- **Responsive UI:** dark scrollable desktop sidebar and fixed mobile bottom navigation with the lime accent `#D2FF4C`.

## Available scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Run the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Type-check the project |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create or apply a development migration |
| `npm run db:seed` | Seed sample catalog and operations data |

## REST API

All business endpoints require the HTTP-only session cookie created by login. Inputs are validated with Zod; administrative and operational routes enforce role permissions server-side.

| Routes | Purpose |
| --- | --- |
| `/api/auth/login`, `/api/auth/logout` | Create and clear the session |
| `/api/products` and `/api/products/:id` | Product catalog |
| `/api/orders` and `/api/orders/:id` | Sales, refunds, and order management |
| `/api/inventory`, `/api/inventory/adjustments` | Inventory view and transactional adjustments |
| `/api/suppliers`, `/api/suppliers/:id`, `/api/suppliers/:id/payments` | Supplier records and payments |
| `/api/purchases`, `/api/purchases/:id`, `/api/purchases/:id/receive`, `/api/purchases/:id/return`, `/api/purchases/:id/cancel` | Purchase lifecycle and stock receiving/returns |
| `/api/expenses`, `/api/expenses/:id`, `/api/expense-categories` | Expenses, recurring entries, and categories |
| `/api/settings` | Authenticated business settings; only Admin can update them |
| `/logo` | Public image response for the saved business logo |
| `/api/reports?from=...&to=...` | Sales, purchasing, supplier, expense, valuation, and P&L data |

Sales, purchase receiving, stock adjustments, refunds, and purchase returns use Prisma transactions so related stock and financial records succeed or roll back together. The schema and sample data are in `prisma/schema.prisma` and `prisma/seed.ts`. Tailwind v4 defines the single accent token in `src/app/globals.css`.
