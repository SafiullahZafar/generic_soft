import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import {
  backupModels,
  backupSidecarContents,
  computeDatabaseTotals,
  computeBackupSummary,
  decodeSnapshotValue,
  findLatestVerifiedBackup,
  formatBackupReport,
  readDatabaseSnapshotTables,
  restoreOrder,
  restoreSnapshotRowsWithSql,
  verifyBackup,
} from "./backup-utils.mjs";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");
const { PrismaClient } = require("@prisma/client");

loadEnvConfig(process.cwd());

const schemaPath = resolve("prisma/schema.prisma");
const backupDirectory = resolve("backups");

function databaseIdentity(value) {
  const url = new URL(value);
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || "3306",
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")).toLowerCase(),
  };
}

function sameDatabase(left, right) {
  return left.host === right.host && left.port === right.port && left.database === right.database;
}

function getDevelopmentUrl() {
  const value = process.env.DATABASE_URL;
  const testValue = process.env.DATABASE_URL_TEST;
  if (!value || !testValue) throw new Error("DATABASE_URL and DATABASE_URL_TEST are required for backup safety checks.");
  let development;
  let test;
  try {
    development = databaseIdentity(value);
    test = databaseIdentity(testValue);
  } catch {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST must be valid MySQL URLs.");
  }
  if (development.database.endsWith("_test") || sameDatabase(development, test)) {
    throw new Error("Refusing backup: DATABASE_URL must identify the separate development database.");
  }
  return value;
}

function getRestoreUrl() {
  const value = process.env.DATABASE_URL_RESTORE;
  if (!value) throw new Error("Set DATABASE_URL_RESTORE to a fresh recovery database.");
  let restore;
  try {
    restore = databaseIdentity(value);
  } catch {
    throw new Error("DATABASE_URL_RESTORE must be a valid MySQL URL.");
  }
  if (!restore.database.endsWith("_restore")) {
    throw new Error("Refusing restore: recovery database name must end in _restore.");
  }
  const development = databaseIdentity(process.env.DATABASE_URL || "");
  const testValue = process.env.DATABASE_URL_TEST;
  if (!testValue || sameDatabase(restore, development) || sameDatabase(restore, databaseIdentity(testValue))) {
    throw new Error("Refusing restore: target must differ from development and test databases.");
  }
  return value;
}

async function getSchemaHash() {
  return createHash("sha256").update(await readFile(schemaPath)).digest("hex");
}

async function saveBackupFile(snapshot) {
  const contents = JSON.stringify(snapshot);
  const hash = createHash("sha256").update(contents).digest("hex");
  await mkdir(backupDirectory, { recursive: true });
  const timestamp = snapshot.createdAt.replace(/[:.]/g, "-");
  const outputPath = resolve(backupDirectory, `generic-soft-${timestamp}.json`);
  const temporaryPath = `${outputPath}.tmp-${process.pid}`;
  const temporarySidecarPath = `${outputPath}.sha256.tmp-${process.pid}`;
  await writeFile(temporaryPath, contents, { encoding: "utf8", flag: "wx", mode: 0o600 });
  await rename(temporaryPath, outputPath);
  try {
    await writeFile(temporarySidecarPath, backupSidecarContents(hash, outputPath), {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporarySidecarPath, `${outputPath}.sha256`);
  } catch (error) {
    await rm(outputPath, { force: true });
    await rm(temporarySidecarPath, { force: true });
    throw error;
  }
  return outputPath;
}

async function readDatabaseTables(prisma) {
  return readDatabaseSnapshotTables(prisma);
}

async function backup() {
  const databaseUrl = getDevelopmentUrl();
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const createdAt = new Date().toISOString();
    const tables = await readDatabaseTables(prisma);
    const summary = computeBackupSummary(tables);
    const snapshot = {
      formatVersion: 2,
      schemaSha256: await getSchemaHash(),
      createdAt,
      ...summary,
      tables,
    };
    const path = await saveBackupFile(snapshot);
    const verified = await verifyBackup(path, {
      expectedSchemaSha256: snapshot.schemaSha256,
      requireRecent: true,
    });
    console.log(JSON.stringify(formatBackupReport(verified), null, 2));
    console.warn("WARNING: This file contains password hashes and private store data. Keep it secure.");
  } finally {
    await prisma.$disconnect();
  }
}

function runRestoreMigrations(databaseUrl, schema = schemaPath) {
  const migration = spawnSync(process.execPath, [
    resolve("node_modules/prisma/build/index.js"),
    "migrate",
    "deploy",
    "--schema",
    schema,
  ], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
  const sanitize = (output) => output
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]");
  if (migration.stdout) process.stdout.write(sanitize(migration.stdout));
  if (migration.stderr) process.stderr.write(sanitize(migration.stderr));
  if (migration.error) throw migration.error;
  if (migration.status !== 0) throw new Error(`Could not apply migrations to the _restore database (exit code ${migration.status ?? 1}).`);
}

async function restore(inputPath, { oldSchema = false } = {}) {
  if (!inputPath) throw new Error("Usage: node scripts/database-backup.mjs restore <backup-file>");
  const databaseUrl = getRestoreUrl();
  const schemaSha256 = await getSchemaHash();
  const verified = await verifyBackup(inputPath, { expectedSchemaSha256: schemaSha256 });
  const migrationSchema = oldSchema
    ? resolve("prisma/rollback/phase0-old/schema.prisma")
    : schemaPath;
  runRestoreMigrations(databaseUrl, migrationSchema);

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    if (oldSchema) {
      await restoreSnapshotRowsWithSql(prisma, verified.snapshot.tables, { requireLegacySchema: true });
      const actual = await computeDatabaseTotals(prisma);
      assert.deepEqual(actual, verified.snapshot.totals, "Old-schema restore totals differ from the verified backup.");
      console.log("Old-schema restore verified. Totals match the backup.");
      console.warn("WARNING: The restore contains password hashes and private store data. Keep it secure.");
      return;
    }
    const restoredCount = await prisma.$transaction(async (transaction) => {
      for (const [, modelName] of backupModels) {
        if (await transaction[modelName].count() !== 0) {
          throw new Error("Refusing restore: every table in the _restore database must be empty.");
        }
      }
      let total = 0;
      for (const tableName of restoreOrder) {
        const [, modelName] = backupModels.find(([name]) => name === tableName);
        const rows = verified.snapshot.tables[tableName].map(decodeSnapshotValue);
        for (let offset = 0; offset < rows.length; offset += 4) {
            const batch = rows.slice(offset, offset + 4);
          await transaction[modelName].createMany({ data: batch });
          total += batch.length;
        }
      }
      return total;
    }, { timeout: 300000 });
    const actualTables = await readDatabaseTables(prisma);
    assert.deepEqual(actualTables, verified.snapshot.tables, "Restored database did not round-trip exactly.");
    console.log(`Restore verified. Rows restored: ${restoredCount}.`);
    console.warn("WARNING: The restore contains password hashes and private store data. Keep it secure.");
  } finally {
    await prisma.$disconnect();
  }
}

async function verify(inputPath) {
  const schemaSha256 = await getSchemaHash();
  const result = inputPath
    ? await verifyBackup(inputPath, { expectedSchemaSha256: schemaSha256 })
    : await findLatestVerifiedBackup(backupDirectory, { expectedSchemaSha256: schemaSha256 });
  console.log(JSON.stringify(formatBackupReport(result), null, 2));
  console.log("Verification: PASS");
}

const [command, inputPath] = process.argv.slice(2);
try {
  if (command === "backup") {
    await backup();
  } else if (command === "verify") {
    await verify(inputPath);
  } else if (command === "verify-latest") {
    await verify();
  } else if (command === "restore") {
    await restore(inputPath);
  } else if (command === "restore-old") {
    await restore(inputPath, { oldSchema: true });
  } else {
    throw new Error("Usage: node scripts/database-backup.mjs backup | verify <file> | verify-latest | restore <file> | restore-old <file>");
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "Database backup operation failed.";
  console.error(message.replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]"));
  process.exitCode = 1;
}
