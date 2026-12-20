import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const { loadEnvConfig } = createRequire(import.meta.url)("@next/env");
loadEnvConfig(process.cwd());

function getServerVersion(versionString) {
  const type = /mariadb/i.test(versionString) ? "MariaDB" : "MySQL";
  const versions = [...versionString.matchAll(/(\d+)\.(\d+)\.(\d+)/g)];
  const match = type === "MariaDB" ? versions[versions.length - 1] : versions[0];
  if (!match) throw new Error("Could not parse the test database server version.");

  const version = match[0];
  const [major, minor] = version.split(".").map(Number);
  const supported = type === "MySQL"
    ? major >= 8
    : major > 10 || (major === 10 && minor >= 4);
  return { type, version, supported };
}

function databaseIdentity(value) {
  const url = new URL(value);
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || "3306",
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")).toLowerCase(),
  };
}

function validateTestDatabase() {
  const developmentUrl = process.env.DATABASE_URL;
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error("DATABASE_URL_TEST is required before running tests.");
  }
  if (!developmentUrl) {
    throw new Error("DATABASE_URL must also be set so the test database can be checked against it.");
  }
  if ((!testUrl.startsWith("mysql://") && !testUrl.startsWith("mysql2://")) ||
      (!developmentUrl.startsWith("mysql://") && !developmentUrl.startsWith("mysql2://"))) {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST must use the MySQL protocol.");
  }

  let development;
  let test;
  try {
    development = databaseIdentity(developmentUrl);
    test = databaseIdentity(testUrl);
  } catch {
    throw new Error("DATABASE_URL and DATABASE_URL_TEST must be valid MySQL URLs.");
  }

  if (!test.database.endsWith("_test")) {
    throw new Error("Refusing to run tests: DATABASE_URL_TEST database name must end with _test.");
  }
  if (test.database === development.database) {
    throw new Error("Refusing to run tests: DATABASE_URL_TEST points to the development database.");
  }
  return testUrl;
}

function runNodeScript(scriptPath, args, env = process.env) {
  const result = spawnSync(process.execPath, [resolve(scriptPath), ...args], {
    env,
    encoding: "utf8",
  });
  const sanitize = (output) => output
    .replace(/mysql(?:2)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/credentials for `[^`]+`/gi, "credentials for [redacted user]");
  if (result.stdout) process.stdout.write(sanitize(result.stdout));
  if (result.stderr) process.stderr.write(sanitize(result.stderr));
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function checkTestDatabaseVersion(databaseUrl) {
  const { PrismaClient } = createRequire(import.meta.url)("@prisma/client");
  const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  let versionString;
  try {
    const [row] = await client.$queryRaw`SELECT VERSION() AS version`;
    versionString = String(row.version);
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    throw new Error(code === "P1000"
      ? "Could not authenticate to DATABASE_URL_TEST (Prisma P1000). Check its local credentials."
      : `Could not read the DATABASE_URL_TEST server version${code ? ` (Prisma ${code})` : ""}.`);
  } finally {
    await client.$disconnect();
  }

  const server = getServerVersion(versionString);
  console.log(`Test database server: ${server.type} ${server.version}`);
  if (!server.supported) {
    throw new Error(`Unsupported test database version: ${server.type} ${server.version}. Use MySQL 8.0+ or MariaDB 10.4+.`);
  }
}

try {
  const testDatabaseUrl = validateTestDatabase();
  const mode = process.argv[2];
  if (mode === "unit") {
    runNodeScript("node_modules/vitest/vitest.mjs", ["run", "--config", "vitest.config.ts"]);
  } else if (mode === "db") {
    await checkTestDatabaseVersion(testDatabaseUrl);
    const env = {
      ...process.env,
      DATABASE_URL: testDatabaseUrl,
      DATABASE_URL_FOR_TEST_GUARD: process.env.DATABASE_URL,
    };
    runNodeScript("node_modules/prisma/build/index.js", ["migrate", "reset", "--force", "--skip-seed", "--skip-generate"], env);
    runNodeScript("scripts/test-legacy-migration.mjs", [], env);
    runNodeScript("scripts/test-phase1-migration.mjs", [], env);
    runNodeScript("node_modules/vitest/vitest.mjs", ["run", "--config", "vitest.db.config.ts"], env);
    runNodeScript("scripts/test-backup-roundtrip.mjs", [], env);
  } else {
    throw new Error("Use npm test or npm run test:db.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Unable to run tests safely.");
  process.exitCode = 1;
}
