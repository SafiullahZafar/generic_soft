import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");
const { PrismaClient } = require("@prisma/client");
loadEnvConfig(process.cwd());

function databaseIdentity(value) {
  const url = new URL(value);
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || "3306",
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")).toLowerCase(),
  };
}

function testDatabaseUrl() {
  const testUrl = process.env.DATABASE_URL;
  const developmentUrl = process.env.DATABASE_URL_FOR_TEST_GUARD;
  if (!testUrl || !developmentUrl) throw new Error("Missing guarded test database configuration.");
  let test;
  let development;
  try {
    test = databaseIdentity(testUrl);
    development = databaseIdentity(developmentUrl);
  } catch {
    throw new Error("Guarded database URLs must be valid MySQL URLs.");
  }
  const same = test.host === development.host && test.port === development.port && test.database === development.database;
  if (!test.database.endsWith("_test") || same) {
    throw new Error("Refusing Phase 1 migration test: DATABASE_URL must point to a separate database ending in _test.");
  }
  return testUrl;
}

async function createPhase0Schema(tempRoot) {
  const prismaRoot = join(tempRoot, "phase0", "prisma");
  const migrationRoot = join(prismaRoot, "migrations");
  await mkdir(migrationRoot, { recursive: true });
  await copyFile("prisma/rollback/phase0-old/schema.prisma", join(prismaRoot, "schema.prisma"));
  await copyFile("prisma/rollback/phase0-old/migrations/migration_lock.toml", join(migrationRoot, "migration_lock.toml"));
  const initialMigration = join(migrationRoot, "20260603120000_init");
  const phase0Migration = join(migrationRoot, "20260604120000_decimal_quantities_and_product_units");
  await mkdir(initialMigration, { recursive: true });
  await mkdir(phase0Migration, { recursive: true });
  await copyFile(
    "prisma/rollback/phase0-old/migrations/20260603120000_init/migration.sql",
    join(initialMigration, "migration.sql"),
  );
  await copyFile(
    "prisma/migrations/20260604120000_decimal_quantities_and_product_units/migration.sql",
    join(phase0Migration, "migration.sql"),
  );
  return join(prismaRoot, "schema.prisma");
}

function runPrisma(args, testUrl) {
  const result = spawnSync(process.execPath, [
    resolve("node_modules/prisma/build/index.js"),
    ...args,
  ], {
    env: { ...process.env, DATABASE_URL: testUrl },
    encoding: "utf8",
  });
  const sanitize = (output) => output
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]");
  if (result.stdout) process.stdout.write(sanitize(result.stdout));
  if (result.stderr) process.stderr.write(sanitize(result.stderr));
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Prisma command failed with exit code ${result.status ?? 1}.`);
}

function formatNumber(value, places) {
  return value && typeof value.toFixed === "function" ? value.toFixed(places) : String(value ?? "0");
}

async function snapshot(prisma) {
  const [totals] = await prisma.$queryRaw`
    SELECT (SELECT COUNT(*) FROM orders) AS orderCount,
      (SELECT CAST(COALESCE(SUM(total), 0) AS DECIMAL(20, 2)) FROM orders) AS orderTotal,
      (SELECT CAST(COALESCE(SUM(stock), 0) AS DECIMAL(20, 3)) FROM products) AS stockQuantity,
      CAST(COALESCE((SELECT SUM(quantity * unitPrice) FROM order_items), 0) AS DECIMAL(20, 5)) AS itemValue
  `;
  const salesByDay = await prisma.$queryRaw`
    SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS period, COUNT(*) AS orderCount,
      CAST(COALESCE(SUM(total), 0) AS DECIMAL(20, 2)) AS total
    FROM orders GROUP BY DATE(createdAt) ORDER BY DATE(createdAt)
  `;
  const productSales = await prisma.$queryRaw`
    SELECT productId, CAST(COALESCE(SUM(quantity), 0) AS DECIMAL(20, 3)) AS quantity,
      CAST(COALESCE(SUM(quantity * unitPrice), 0) AS DECIMAL(20, 5)) AS itemValue
    FROM order_items GROUP BY productId ORDER BY productId
  `;
  return {
    orderCount: String(totals.orderCount),
    orderTotal: formatNumber(totals.orderTotal, 2),
    stockQuantity: formatNumber(totals.stockQuantity, 3),
    itemValue: formatNumber(totals.itemValue, 5),
    reports: {
      salesByDay: salesByDay.map((row) => [row.period, String(row.orderCount), formatNumber(row.total, 2)]),
      productSales: productSales.map((row) => [String(row.productId), formatNumber(row.quantity, 3), formatNumber(row.itemValue, 5)]),
    },
  };
}

async function insertPhase0Fixture(prisma) {
  const now = new Date();
  await prisma.$executeRaw`
    INSERT INTO categories (name, createdAt, updatedAt)
    VALUES ('Phase 1 migration fixture', ${now}, ${now})
  `;
  const [{ id: categoryId }] = await prisma.$queryRaw`SELECT id FROM categories WHERE name = 'Phase 1 migration fixture'`;
  await prisma.$executeRaw`
    INSERT INTO users (id, name, email, passwordHash, role, createdAt, updatedAt)
    VALUES ('phase1-migration-user', 'Migration Fixture', 'phase1-migration@example.test', 'unused-test-hash', 'ADMIN', ${now}, ${now})
  `;
  await prisma.$executeRaw`
    INSERT INTO products (sku, name, price, costPrice, stock, reorderLevel, unit, isActive, categoryId, createdAt, updatedAt)
    VALUES ('PHASE1-MIGRATION-ITEM', 'Migration Fixture Item', 2.00, 1.00, 10.250, 1.000, 'KG', 1, ${categoryId}, ${now}, ${now})
  `;
  const [{ id: productId }] = await prisma.$queryRaw`SELECT id FROM products WHERE sku = 'PHASE1-MIGRATION-ITEM'`;
  await prisma.$executeRaw`
    INSERT INTO orders (id, orderNumber, userId, paymentMethod, status, subtotal, discount, tax, total, createdAt, updatedAt)
    VALUES ('phase1-migration-order', 'PHASE1-MIGRATION-ORDER', 'phase1-migration-user', 'CASH', 'COMPLETED', 1.00, 0.00, 0.08, 1.08, ${now}, ${now})
  `;
  await prisma.$executeRaw`
    INSERT INTO order_items (orderId, productId, productName, quantity, unitPrice, costPrice, createdAt)
    VALUES ('phase1-migration-order', ${productId}, 'Migration Fixture Item', 0.500, 2.00, 1.00, ${now})
  `;
}

async function main() {
  const testUrl = testDatabaseUrl();
  const tempRoot = await mkdtemp(join(tmpdir(), "generic-soft-phase1-migration-"));
  let prisma;
  try {
    const phase0Schema = await createPhase0Schema(tempRoot);
    runPrisma([
      "migrate", "reset", "--force", "--skip-seed", "--skip-generate",
      "--schema", phase0Schema,
    ], testUrl);

    prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
    await insertPhase0Fixture(prisma);
    const before = await snapshot(prisma);
    await prisma.$disconnect();
    prisma = undefined;

    runPrisma(["migrate", "deploy"], testUrl);

    prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
    const after = await snapshot(prisma);
    assert.deepEqual(after, before, "Phase 1 must preserve existing totals and report query results.");
    const [order] = await prisma.$queryRaw`
      SELECT customerId, paidAmount, total, source
      FROM orders WHERE id = 'phase1-migration-order'
    `;
    assert.equal(order.customerId, null);
    assert.equal(order.source, "pos");
    assert.equal(order.paidAmount.toFixed(2), order.total.toFixed(2));
    const generalCategory = await prisma.expenseCategory.count({ where: { name: "General" } });
    assert.equal(generalCategory, 1);
    const product = await prisma.product.findUniqueOrThrow({ where: { sku: "PHASE1-MIGRATION-ITEM" } });
    assert.equal(product.trackStock, true);

    console.log("Phase 1 migration totals:");
    console.log("Metric | Before | After");
    for (const metric of ["orderCount", "orderTotal", "stockQuantity", "itemValue"]) {
      console.log(`${metric} | ${before[metric]} | ${after[metric]}`);
    }
    console.log("Report comparisons: 2 passed");
    console.log("Historical order backfill and default category: PASS");
  } finally {
    if (prisma) await prisma.$disconnect();
    await rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown Phase 1 migration test error.";
  console.error(message
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]"));
  process.exitCode = 1;
});
