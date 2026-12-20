import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import {
  backupModels,
  backupSidecarContents,
  computeBackupSummary,
  decodeSnapshotValue,
  readDatabaseSnapshotTables,
  restoreOrder,
  verifyBackup,
} from "./backup-utils.mjs";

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

function getTestUrl() {
  const testUrl = process.env.DATABASE_URL_TEST;
  const developmentUrl = process.env.DATABASE_URL_FOR_TEST_GUARD || process.env.DATABASE_URL;
  if (!testUrl || !developmentUrl) throw new Error("Missing guarded test database configuration.");
  const test = databaseIdentity(testUrl);
  const development = databaseIdentity(developmentUrl);
  if (!test.database.endsWith("_test") ||
      (test.host === development.host && test.port === development.port && test.database === development.database)) {
    throw new Error("Refusing backup round-trip outside the separate _test database.");
  }
  return testUrl;
}

function runTestReset(testUrl) {
  const result = spawnSync(process.execPath, [
    resolve("node_modules/prisma/build/index.js"),
    "migrate",
    "reset",
    "--force",
    "--skip-seed",
    "--skip-generate",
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
  if (result.status !== 0) throw new Error(`Test database reset failed with exit code ${result.status ?? 1}.`);
}

async function getSchemaHash() {
  return createHash("sha256").update(await readFile(resolve("prisma/schema.prisma"))).digest("hex");
}

async function exportTables(prisma) {
  return readDatabaseSnapshotTables(prisma);
}

async function createRoundTripFixture(prisma) {
  const timestamp = new Date("2024-02-03T04:05:06.789Z");
  const nextTimestamp = new Date("2024-02-04T05:06:07.123Z");
  const longUrdu = `${"دکان کی رسید ".repeat(12000)} اختتام`;
  const logo = `data:image/png;base64,${"ABCD".repeat(20000)}`;

  await prisma.$transaction(async (transaction) => {
    const user = await transaction.user.create({
      data: {
        name: "ٹیسٹ منتظم",
        email: "roundtrip@example.invalid",
        passwordHash: "test-only-hash",
        role: "ADMIN",
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    const customer = await transaction.customer.create({
      data: {
        name: "ٹیسٹ گاہک",
        phone: "03001234567",
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    await transaction.customerAlias.create({
      data: {
        customerId: customer.id,
        alias: "گاہک علی",
        normalizedAlias: "گاہک علی",
      },
    });
    const category = await transaction.category.create({
      data: { name: "اردو زمرہ", createdAt: timestamp, updatedAt: nextTimestamp },
    });
    const product = await transaction.product.create({
      data: {
        sku: "ROUNDTRIP-001",
        name: "اردو شے",
        description: longUrdu,
        image: null,
        price: "7.25",
        costPrice: null,
        stock: "12.375",
        reorderLevel: "1.125",
        unit: "KG",
        categoryId: category.id,
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    await transaction.productAlias.create({
      data: {
        productId: product.id,
        alias: "اردو شے متبادل",
        normalizedAlias: "اردو شے متبادل",
      },
    });
    const order = await transaction.order.create({
      data: {
        orderNumber: "ROUNDTRIP-ORDER",
        userId: user.id,
        paymentMethod: "CASH",
        paidAmount: "7.83",
        subtotal: "7.25",
        discount: "0.00",
        tax: "0.58",
        total: "7.83",
        createdAt: timestamp,
        updatedAt: nextTimestamp,
        items: {
          create: {
            productId: product.id,
            productName: "اردو شے",
            quantity: "1.125",
            unitPrice: "6.96",
            costPrice: null,
            createdAt: nextTimestamp,
          },
        },
      },
    });
    const supplier = await transaction.supplier.create({
      data: {
        name: "ٹیسٹ سپلائر",
        phone: null,
        email: null,
        address: longUrdu,
        balanceOwed: "-2.50",
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    const purchase = await transaction.purchase.create({
      data: {
        invoiceNumber: "ROUNDTRIP-INVOICE",
        supplierId: supplier.id,
        status: "RECEIVED",
        paymentStatus: "PARTIAL",
        date: timestamp,
        subtotal: "5.25",
        total: "5.25",
        amountPaid: "2.00",
        createdAt: timestamp,
        updatedAt: nextTimestamp,
        items: {
          create: {
            productId: product.id,
            quantity: "2.250",
            returnedQuantity: "0.125",
            costPrice: "2.33",
            createdAt: nextTimestamp,
          },
        },
      },
    });
    await transaction.supplierPayment.create({
      data: {
        supplierId: supplier.id,
        purchaseId: purchase.id,
        amount: "2.00",
        method: "CARD",
        note: null,
        paidAt: timestamp,
        createdAt: nextTimestamp,
      },
    });
    const customerPayment = await transaction.customerPayment.create({
      data: {
        customerId: customer.id,
        amount: "1.23",
        method: "CASH",
        note: "اردو ادائیگی",
        createdById: user.id,
        createdAt: timestamp,
      },
    });
    await transaction.ledgerEntry.create({
      data: {
        customerId: customer.id,
        type: "PAYMENT",
        amount: "-1.23",
        paymentId: customerPayment.id,
        createdById: user.id,
        createdAt: nextTimestamp,
      },
    });
    await transaction.stockMovement.create({
      data: {
        productId: product.id,
        userId: user.id,
        type: "SALE",
        quantity: "-1.125",
        reason: "اردو وجہ",
        note: null,
        createdAt: nextTimestamp,
      },
    });
    const expenseCategory = await transaction.expenseCategory.create({
      data: { name: "اردو خرچ", isSystem: false, createdAt: timestamp, updatedAt: nextTimestamp },
    });
    await transaction.expenseCategoryAlias.create({
      data: {
        categoryId: expenseCategory.id,
        alias: "اردو خرچ متبادل",
        normalizedAlias: "اردو خرچ متبادل",
      },
    });
    const recurring = await transaction.recurringExpense.create({
      data: {
        categoryId: expenseCategory.id,
        amount: "12.34",
        paymentMethod: "CASH",
        description: longUrdu,
        dayOfMonth: 3,
        isActive: true,
        lastGeneratedAt: timestamp,
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    await transaction.expense.create({
      data: {
        date: timestamp,
        categoryId: expenseCategory.id,
        amount: "12.34",
        paymentMethod: "CASH",
        description: longUrdu,
        receiptUrl: logo,
        recurringExpenseId: recurring.id,
        createdById: user.id,
        createdAt: timestamp,
        updatedAt: nextTimestamp,
      },
    });
    await transaction.storeSettings.create({
      data: {
        id: 1,
        businessName: "ٹیسٹ دکان",
        address: longUrdu,
        phone: null,
        currency: "PKR",
        taxRate: "8.00",
        logoUrl: logo,
        updatedAt: nextTimestamp,
      },
    });
    assert.ok(order.id);
  }, { timeout: 30000 });
}

async function restoreTables(prisma, tables) {
  await prisma.$transaction(async (transaction) => {
    await transaction.expenseCategory.deleteMany({
      where: { name: "General", isSystem: true },
    });
    for (const [, modelName] of backupModels) {
      if (await transaction[modelName].count() !== 0) {
        throw new Error("Backup round-trip target was not empty after reset.");
      }
    }
    for (const tableName of restoreOrder) {
      const [, modelName] = backupModels.find(([name]) => name === tableName);
      const rows = tables[tableName].map(decodeSnapshotValue);
      if (rows.length) await transaction[modelName].createMany({ data: rows });
    }
  }, { timeout: 300000 });
}

async function main() {
  const testUrl = getTestUrl();
  const tempDirectory = await mkdtemp(join(tmpdir(), "generic-soft-backup-roundtrip-"));
  const backupPath = join(tempDirectory, "roundtrip.json");
  try {
    runTestReset(testUrl);
    const source = new PrismaClient({ datasources: { db: { url: testUrl } } });
    let snapshot;
    try {
      await createRoundTripFixture(source);
      const tables = await exportTables(source);
      snapshot = {
        formatVersion: 2,
        schemaSha256: await getSchemaHash(),
        createdAt: new Date().toISOString(),
        ...computeBackupSummary(tables),
        tables,
      };
      const contents = JSON.stringify(snapshot);
      const hash = createHash("sha256").update(contents).digest("hex");
      await writeFile(backupPath, contents, { encoding: "utf8", flag: "wx" });
      await writeFile(`${backupPath}.sha256`, backupSidecarContents(hash, backupPath), { encoding: "utf8", flag: "wx" });
      await verifyBackup(backupPath, { expectedSchemaSha256: snapshot.schemaSha256, requireRecent: true });
    } finally {
      await source.$disconnect();
    }

    runTestReset(testUrl);
    const target = new PrismaClient({ datasources: { db: { url: testUrl } } });
    try {
      await restoreTables(target, snapshot.tables);
      const actual = await exportTables(target);
      assert.deepEqual(actual, snapshot.tables, "A stored database value changed during backup and restore.");
      const rows = Object.values(snapshot.tableCounts).reduce((sum, count) => sum + count, 0);
      console.log(`Database backup/restore round-trip: PASS; rows=${rows}; exact values verified.`);
    } finally {
      await target.$disconnect();
    }
  } finally {
    await rm(tempDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Database backup round-trip failed.");
  process.exitCode = 1;
});
