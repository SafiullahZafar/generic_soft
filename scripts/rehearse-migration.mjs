import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import {
  computeDatabaseTotals,
  hashText,
  restoreSnapshotRowsWithSql,
  verifyBackup,
} from "./backup-utils.mjs";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");
const { PrismaClient } = require("@prisma/client");
loadEnvConfig(process.cwd());

const phase0Migration = "20260604120000_decimal_quantities_and_product_units";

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
  const developmentUrl = process.env.DATABASE_URL;
  if (!testUrl || !developmentUrl) throw new Error("DATABASE_URL and DATABASE_URL_TEST are required.");
  let test;
  let development;
  try {
    test = databaseIdentity(testUrl);
    development = databaseIdentity(developmentUrl);
  } catch {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST must be valid MySQL URLs.");
  }
  const same = test.host === development.host &&
    test.port === development.port &&
    test.database === development.database;
  if (!test.database.endsWith("_test") || same) {
    throw new Error("Refusing rehearsal: DATABASE_URL_TEST must end in _test and differ from DATABASE_URL.");
  }
  return testUrl;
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

function gitShow(path) {
  return execFileSync("git", ["show", `HEAD:${path}`], { encoding: "utf8" });
}

function oldMigrationFiles() {
  const output = execFileSync("git", [
    "ls-tree", "-r", "--name-only", "HEAD", "--", "prisma/migrations",
  ], { encoding: "utf8" });
  return output.split(/\r?\n/).filter((path) =>
    /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(path));
}

async function createMigrationSchemas(tempRoot) {
  const oldSchemaPath = join(tempRoot, "old", "prisma", "schema.prisma");
  const oldMigrationRoot = join(tempRoot, "old", "prisma", "migrations");
  const phaseSchemaPath = join(tempRoot, "phase0", "prisma", "schema.prisma");
  const phaseMigrationRoot = join(tempRoot, "phase0", "prisma", "migrations");
  const oldFiles = oldMigrationFiles();
  if (oldFiles.length === 0) throw new Error("No pre-Phase 0 Prisma migrations were found in HEAD.");
  await mkdir(oldMigrationRoot, { recursive: true });
  await mkdir(phaseMigrationRoot, { recursive: true });
  await writeFile(oldSchemaPath, gitShow("prisma/schema.prisma"));
  await writeFile(join(oldMigrationRoot, "migration_lock.toml"), gitShow("prisma/migrations/migration_lock.toml"));
  await writeFile(phaseSchemaPath, await readFile(resolve("prisma/schema.prisma")));
  await copyFile(resolve("prisma/migrations/migration_lock.toml"), join(phaseMigrationRoot, "migration_lock.toml"));

  for (const migrationFile of oldFiles) {
    const relative = migrationFile.slice("prisma/migrations/".length);
    const oldTarget = join(oldMigrationRoot, relative);
    const phaseTarget = join(phaseMigrationRoot, relative);
    await mkdir(join(oldTarget, ".."), { recursive: true });
    await mkdir(join(phaseTarget, ".."), { recursive: true });
    const contents = gitShow(migrationFile);
    await writeFile(oldTarget, contents);
    await writeFile(phaseTarget, contents);
  }
  const phaseSource = resolve(`prisma/migrations/${phase0Migration}/migration.sql`);
  const phaseTarget = join(phaseMigrationRoot, phase0Migration, "migration.sql");
  await mkdir(join(phaseMigrationRoot, phase0Migration), { recursive: true });
  await copyFile(phaseSource, phaseTarget);
  return { oldSchemaPath, phaseSchemaPath };
}

function normalizeReportRows(rows) {
  return rows.map((row) => Object.fromEntries(Object.entries(row)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => {
      if (typeof value === "bigint") return [key, value.toString()];
      if (value instanceof Date) return [key, value.toISOString()];
      if (value && typeof value.toFixed === "function") return [key, value.toFixed()];
      return [key, value];
    })));
}

async function reportFingerprints(prisma) {
  const queries = {
    salesByDay: `SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS period, COUNT(*) AS orderCount, COALESCE(SUM(total), 0) AS total FROM orders GROUP BY DATE(createdAt) ORDER BY DATE(createdAt)`,
    productSales: `SELECT productId, COALESCE(CAST(SUM(quantity) AS DECIMAL(20, 3)), 0) AS quantity, COALESCE(CAST(SUM(quantity * unitPrice) AS DECIMAL(20, 5)), 0) AS itemTotal FROM order_items GROUP BY productId ORDER BY productId`,
    categorySales: `SELECT p.categoryId, COALESCE(CAST(SUM(oi.quantity) AS DECIMAL(20, 3)), 0) AS quantity, COALESCE(CAST(SUM(oi.quantity * oi.unitPrice) AS DECIMAL(20, 5)), 0) AS itemTotal FROM order_items oi JOIN products p ON p.id = oi.productId GROUP BY p.categoryId ORDER BY p.categoryId`,
    purchases: `SELECT DATE_FORMAT(date, '%Y-%m-%d') AS period, status, COUNT(*) AS purchaseCount, COALESCE(SUM(total), 0) AS total FROM purchases WHERE status <> 'CANCELLED' GROUP BY DATE(date), status ORDER BY DATE(date), status`,
    expenses: `SELECT categoryId, COUNT(*) AS expenseCount, COALESCE(SUM(amount), 0) AS total FROM expenses GROUP BY categoryId ORDER BY categoryId`,
    stockValuation: `SELECT COUNT(*) AS productCount, COALESCE(CAST(SUM(stock) AS DECIMAL(20, 3)), 0) AS quantity, COALESCE(CAST(SUM(stock * COALESCE(costPrice, 0)) AS DECIMAL(20, 5)), 0) AS value FROM products WHERE isActive = 1`,
    supplierBalances: `SELECT COUNT(*) AS supplierCount, COALESCE(SUM(balanceOwed), 0) AS balance FROM suppliers WHERE isActive = 1`,
  };
  const result = {};
  for (const [name, sql] of Object.entries(queries)) {
    const rows = normalizeReportRows(await prisma.$queryRawUnsafe(sql));
    result[name] = {
      rowCount: rows.length,
      sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    };
  }
  return result;
}

async function serverVersion(prisma) {
  const [row] = await prisma.$queryRaw`SELECT VERSION() AS version`;
  const text = String(row.version);
  const type = /mariadb/i.test(text) ? "MariaDB" : "MySQL";
  const versions = [...text.matchAll(/(\d+)\.(\d+)\.(\d+)/g)];
  const match = type === "MariaDB" ? versions[versions.length - 1] : versions[0];
  if (!match) throw new Error("Could not determine the guarded test database server version.");
  const [major, minor] = match[0].split(".").map(Number);
  const supported = type === "MariaDB"
    ? major > 10 || (major === 10 && minor >= 4)
    : major >= 8;
  console.log(`Test server: ${type} ${match[0]}`);
  if (!supported) throw new Error("Rehearsal requires MySQL 8.0+ or MariaDB 10.4+.");
}

async function main() {
  const testUrl = getTestUrl();
  const inputPath = process.argv[2];
  if (!inputPath) throw new Error("Usage: node scripts/rehearse-migration.mjs <verified-backup-file>");
  const schemaHash = hashText(await readFile(resolve("prisma/schema.prisma")));
  const backup = await verifyBackup(inputPath, { expectedSchemaSha256: schemaHash, requireRecent: true });
  const tempRoot = await mkdtemp(join(tmpdir(), "generic-soft-phase0-rehearsal-"));
  let prisma;
  try {
    const [schemas, client] = await Promise.all([
      createMigrationSchemas(tempRoot),
      Promise.resolve(new PrismaClient({ datasources: { db: { url: testUrl } } })),
    ]);
    prisma = client;
    await serverVersion(prisma);

    runPrisma([
      "migrate", "reset", "--force", "--skip-seed", "--skip-generate",
      "--schema", schemas.oldSchemaPath,
    ], testUrl);
    await restoreSnapshotRowsWithSql(prisma, backup.snapshot.tables, { requireLegacySchema: true });
    const beforeTotals = await computeDatabaseTotals(prisma);
    const beforeReports = await reportFingerprints(prisma);

    await prisma.$disconnect();
    prisma = undefined;

    runPrisma([
      "migrate", "deploy", "--schema", schemas.phaseSchemaPath,
    ], testUrl);

    prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
    const afterTotals = await computeDatabaseTotals(prisma);
    const afterReports = await reportFingerprints(prisma);
    console.log("Migration totals (numeric values only):");
    console.table(Object.keys(beforeTotals).map((metric) => ({
      metric,
      before: beforeTotals[metric],
      after: afterTotals[metric],
    })));
    const totalsMatch = JSON.stringify(beforeTotals) === JSON.stringify(afterTotals);
    console.log(`Totals comparison: ${totalsMatch ? "PASS" : "FAIL"}`);
    console.log("Key report query comparisons:");
    console.table(Object.keys(beforeReports).map((query) => ({
      query,
      rowsBefore: beforeReports[query].rowCount,
      rowsAfter: afterReports[query].rowCount,
      match: beforeReports[query].sha256 === afterReports[query].sha256 ? "PASS" : "FAIL",
    })));
    const reportsMatch = JSON.stringify(beforeReports) === JSON.stringify(afterReports);
    console.log(`Report comparison: ${reportsMatch ? "PASS" : "FAIL"}`);
    assert.deepEqual(afterTotals, beforeTotals, "Phase 0 changed one or more requested totals.");
    assert.deepEqual(afterReports, beforeReports, "Phase 0 changed one or more report query results.");
  } finally {
    if (prisma) await prisma.$disconnect();
    await rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Migration rehearsal failed.");
  process.exitCode = 1;
});
