import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { computeBackupSummary, readDatabaseSnapshotTables } from "./backup-utils.mjs";

const { PrismaClient } = createRequire(import.meta.url)("@prisma/client");

function databaseName(value) {
  const url = new URL(value);
  return decodeURIComponent(url.pathname.replace(/^\/+/, "")).toLowerCase();
}

function verifyTargetDatabase() {
  const testUrl = process.env.DATABASE_URL;
  const developmentUrl = process.env.DATABASE_URL_FOR_TEST_GUARD;
  if (!testUrl || !developmentUrl) throw new Error("Missing guarded test database configuration.");
  if (!databaseName(testUrl).endsWith("_test") || databaseName(testUrl) === databaseName(developmentUrl)) {
    throw new Error("Refusing legacy migration verification outside the separate _test database.");
  }
}

function runMigrationDeploy() {
  const result = spawnSync(process.execPath, [
    resolve("node_modules/prisma/build/index.js"),
    "migrate",
    "deploy",
  ], { env: process.env, encoding: "utf8" });
  const sanitize = (output) => output
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]");
  if (result.stdout) process.stdout.write(sanitize(result.stdout));
  if (result.stderr) process.stderr.write(sanitize(result.stderr));
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Prisma migrate deploy failed with exit code ${result.status ?? 1}.`);
}

async function main() {
  verifyTargetDatabase();
  const prisma = new PrismaClient();
  const data = {};
  try {
    const category = await prisma.category.create({ data: { name: "Migration verification" } });
    const supplier = await prisma.supplier.create({ data: { name: "Migration verification supplier" } });
    const product = await prisma.product.create({
      data: {
        sku: "MIGRATION-VERIFY-001",
        name: "Migration verification product",
        price: "5.00",
        costPrice: "2.00",
        stock: "123",
        reorderLevel: "5",
        unit: "PIECE",
        categoryId: category.id,
      },
    });
    const order = await prisma.order.create({
      data: {
        orderNumber: "MIGRATION-VERIFY-ORDER",
        paymentMethod: "CASH",
        subtotal: "10.00",
        discount: "0.00",
        tax: "0.80",
        total: "10.80",
        items: {
          create: {
            productId: product.id,
            productName: product.name,
            quantity: "2",
            unitPrice: "5.00",
            costPrice: "2.00",
          },
        },
      },
      include: { items: true },
    });
    const purchase = await prisma.purchase.create({
      data: {
        invoiceNumber: "MIGRATION-VERIFY-INVOICE",
        supplierId: supplier.id,
        status: "RECEIVED",
        paymentStatus: "PAID",
        subtotal: "6.00",
        total: "6.00",
        amountPaid: "6.00",
        items: {
          create: {
            productId: product.id,
            quantity: "3",
            returnedQuantity: "1",
            costPrice: "2.00",
          },
        },
      },
      include: { items: true },
    });
    const movement = await prisma.stockMovement.create({
      data: {
        productId: product.id,
        type: "ADJUSTMENT",
        quantity: "-2",
        reason: "Migration verification",
      },
    });
    const orderTotals = await prisma.order.aggregate({ _sum: { subtotal: true, total: true } });
    data.productId = product.id;
    data.orderId = order.id;
    data.purchaseId = purchase.id;
    data.movementId = movement.id;
    data.expected = {
      stock: product.stock.toFixed(3),
      reorderLevel: product.reorderLevel.toFixed(3),
      orderSubtotal: orderTotals._sum.subtotal?.toFixed(2),
      orderTotal: orderTotals._sum.total?.toFixed(2),
      orderItemQuantity: order.items[0].quantity.toFixed(3),
      purchaseItemQuantity: purchase.items[0].quantity.toFixed(3),
      purchaseReturnedQuantity: purchase.items[0].returnedQuantity.toFixed(3),
      movementQuantity: movement.quantity.toFixed(3),
    };

    await prisma.$executeRawUnsafe(
      "ALTER TABLE `products` DROP COLUMN `unit`, MODIFY `stock` INT NOT NULL DEFAULT 0, MODIFY `reorderLevel` INT NOT NULL DEFAULT 5",
    );
    await prisma.$executeRawUnsafe("ALTER TABLE `order_items` MODIFY `quantity` INT NOT NULL");
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `purchase_items` MODIFY `quantity` INT NOT NULL, MODIFY `returnedQuantity` INT NOT NULL DEFAULT 0",
    );
    await prisma.$executeRawUnsafe("ALTER TABLE `stock_movements` MODIFY `quantity` INT NOT NULL");
    await prisma.$executeRaw`
      DELETE FROM _prisma_migrations
      WHERE migration_name = '20260604120000_decimal_quantities_and_product_units'
    `;
    const legacySnapshotTables = await readDatabaseSnapshotTables(prisma);
    const legacyProduct = legacySnapshotTables.products[0];
    assert.equal(legacyProduct.unit, "PIECE");
    assert.equal(typeof legacyProduct.stock, "string");
    assert.equal(computeBackupSummary(legacySnapshotTables).totals.stockQuantitySum, "123.000");
    console.log("Legacy-schema backup extraction: PASS");
  } finally {
    await prisma.$disconnect();
  }

  runMigrationDeploy();

  const migratedPrisma = new PrismaClient();
  try {
    const [product, order, purchase, movement] = await Promise.all([
      migratedPrisma.product.findUniqueOrThrow({ where: { id: data.productId } }),
      migratedPrisma.order.findUniqueOrThrow({ where: { id: data.orderId }, include: { items: true } }),
      migratedPrisma.purchase.findUniqueOrThrow({ where: { id: data.purchaseId }, include: { items: true } }),
      migratedPrisma.stockMovement.findUniqueOrThrow({ where: { id: data.movementId } }),
    ]);
    const orderTotals = await migratedPrisma.order.aggregate({ _sum: { subtotal: true, total: true } });
    const actual = {
      stock: product.stock.toFixed(3),
      reorderLevel: product.reorderLevel.toFixed(3),
      orderSubtotal: orderTotals._sum.subtotal?.toFixed(2),
      orderTotal: orderTotals._sum.total?.toFixed(2),
      orderItemQuantity: order.items[0].quantity.toFixed(3),
      purchaseItemQuantity: purchase.items[0].quantity.toFixed(3),
      purchaseReturnedQuantity: purchase.items[0].returnedQuantity.toFixed(3),
      movementQuantity: movement.quantity.toFixed(3),
    };
    assert.deepEqual(actual, data.expected);
    assert.equal(product.unit, "PIECE");
    console.log("Legacy migration check: stock, order, purchase, movement, and report totals preserved.");
  } finally {
    await migratedPrisma.$disconnect();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown migration verification error.";
  console.error(message
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]"));
  process.exitCode = 1;
});
