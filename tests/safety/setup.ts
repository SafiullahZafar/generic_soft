import { createRequire } from "node:module";

const nextEnv = createRequire(import.meta.url)("@next/env") as typeof import("@next/env");
nextEnv.loadEnvConfig(process.cwd());

function databaseIdentity(value: string) {
  const url = new URL(value);
  return {
    host: url.hostname.toLowerCase(),
    port: url.port || "3306",
    database: decodeURIComponent(url.pathname.replace(/^\/+/, "")).toLowerCase(),
  };
}

const developmentUrl = process.env.DATABASE_URL_FOR_TEST_GUARD ?? process.env.DATABASE_URL;
const testUrl = process.env.DATABASE_URL_TEST;

if (!testUrl || !developmentUrl) {
  throw new Error("Tests require both DATABASE_URL and DATABASE_URL_TEST to be configured.");
}
if ((!testUrl.startsWith("mysql://") && !testUrl.startsWith("mysql2://")) ||
    (!developmentUrl.startsWith("mysql://") && !developmentUrl.startsWith("mysql2://"))) {
  throw new Error("Tests require MySQL DATABASE_URL and DATABASE_URL_TEST values.");
}

let development: ReturnType<typeof databaseIdentity>;
let test: ReturnType<typeof databaseIdentity>;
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
