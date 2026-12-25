import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline/promises";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import {
  computeDatabaseTotals,
  findLatestVerifiedBackup,
  hashText,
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
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")),
  };
}

function validateTarget() {
  const developmentUrl = process.env.DATABASE_URL;
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!developmentUrl || !testUrl) {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST are both required.");
  }
  let development;
  let test;
  try {
    development = databaseIdentity(developmentUrl);
    test = databaseIdentity(testUrl);
  } catch {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST must be valid MySQL URLs.");
  }
  const same = development.host === test.host &&
    development.port === test.port &&
    development.database.toLowerCase() === test.database.toLowerCase();
  if (development.database.toLowerCase().endsWith("_test") || same) {
    throw new Error("Refusing migration: target must be a development database, separate from _test.");
  }
  return development;
}

function runPrisma(args) {
  const result = spawnSync(process.execPath, [
    resolve("node_modules/prisma/build/index.js"),
    ...args,
  ], { env: process.env, encoding: "utf8" });
  const sanitize = (output) => output
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]");
  const stdout = sanitize(result.stdout ?? "");
  const stderr = sanitize(result.stderr ?? "");
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (result.error) throw result.error;
  return { status: result.status ?? 1, output: `${stdout}\n${stderr}` };
}

function printComparison(before, after) {
  console.table(Object.keys(before).map((metric) => ({
    metric,
    before: before[metric],
    after: after[metric],
  })));
}

async function main() {
  const target = validateTarget();
  console.log(`Target host: ${target.host}${target.port === "3306" ? "" : `:${target.port}`}`);
  console.log(`Target database: ${target.database}`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  let confirmation;
  try {
    confirmation = await prompt.question("Type the database name to continue: ");
  } finally {
    prompt.close();
  }
  if (confirmation !== target.database) {
    throw new Error("Database name did not match; no migration was run.");
  }

  const schemaHash = hashText(await readFile(resolve("prisma/schema.prisma")));
  const verifiedBackup = await findLatestVerifiedBackup(resolve("backups"), {
    expectedSchemaSha256: schemaHash,
    requireRecent: true,
  });
  const before = verifiedBackup.snapshot.totals;
  console.log(`Verified backup SHA-256: ${verifiedBackup.hash}`);

  const migration = runPrisma(["migrate", "deploy"]);
  if (migration.status !== 0) throw new Error(`Prisma migrate deploy failed with exit code ${migration.status}.`);

  // Before the first query: afterwards this process holds the engine file open, and Windows refuses to replace it.
  const generation = runPrisma(["generate"]);
  const generationPassed = generation.status === 0;
  if (generation.status !== 0) {
    console.error(/EPERM/i.test(generation.output)
      ? "WARNING: Prisma generate failed with EPERM. Stop all Node processes, then run `npm run db:generate` again."
      : `WARNING: Prisma generate failed with exit code ${generation.status}.`);
  }
  console.log(`Prisma generate: ${generationPassed ? "PASS" : "FAIL"}`);

  const prisma = new PrismaClient();
  let after;
  try {
    after = await computeDatabaseTotals(prisma);
  } finally {
    await prisma.$disconnect();
  }
  printComparison(before, after);
  const totalsMatch = JSON.stringify(before) === JSON.stringify(after);
  console.log(`Migration data comparison: ${totalsMatch ? "PASS" : "FAIL"}`);

  const status = runPrisma(["migrate", "status"]);
  console.log(`Prisma migrate status: ${status.status === 0 ? "PASS" : "FAIL"}`);
  if (!totalsMatch || !generationPassed || status.status !== 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Development migration was refused.");
  process.exitCode = 1;
}
