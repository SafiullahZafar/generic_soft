import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

const prisma = new PrismaClient();

afterAll(async () => {
  await prisma.$disconnect();
});

describe("migrated test database", () => {
  it("runs on MySQL 8.0+ or MariaDB 10.4+", async () => {
    const [row] = await prisma.$queryRaw<Array<{ version: string }>>`SELECT VERSION() AS version`;
    const type = /mariadb/i.test(row.version) ? "MariaDB" : "MySQL";
    const versions = [...row.version.matchAll(/(\d+)\.(\d+)\.(\d+)/g)];
    const match = type === "MariaDB" ? versions[versions.length - 1] : versions[0];
    if (!match) throw new Error("Could not parse the database server version.");
    const version = match[0];
    const [major, minor] = version.split(".").map(Number);
    console.log(`Test database server: ${type} ${version}`);
    const supported = type === "MySQL"
      ? major >= 8
      : major > 10 || (major === 10 && minor >= 4);
    expect(supported, `Unsupported test database version: ${type} ${version}. Use MySQL 8.0+ or MariaDB 10.4+.`).toBe(true);
  });

  it("connects only to the guarded test database", async () => {
    const [row] = await prisma.$queryRaw<Array<{ databaseName: string }>>`SELECT DATABASE() AS databaseName`;
    expect(row.databaseName.toLowerCase()).toMatch(/_test$/);
  });

  it("records the applied Prisma migrations", async () => {
    const [row] = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS count
      FROM _prisma_migrations
      WHERE finished_at IS NOT NULL
    `;
    expect(Number(row.count)).toBeGreaterThan(0);
  });

  it("uses decimal quantities and default piece units", async () => {
    const quantityColumns = await prisma.$queryRaw<Array<{ tableName: string; columnName: string; dataType: string; numericPrecision: bigint | number; numericScale: bigint | number }>>`
      SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, DATA_TYPE AS dataType,
        NUMERIC_PRECISION AS numericPrecision, NUMERIC_SCALE AS numericScale
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND (
          (TABLE_NAME = 'products' AND COLUMN_NAME IN ('stock', 'reorderLevel')) OR
          (TABLE_NAME = 'order_items' AND COLUMN_NAME = 'quantity') OR
          (TABLE_NAME = 'purchase_items' AND COLUMN_NAME IN ('quantity', 'returnedQuantity')) OR
          (TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'quantity')
        )
    `;
    expect(quantityColumns).toHaveLength(6);
    for (const column of quantityColumns) {
      expect(column.dataType).toBe("decimal");
      expect(String(column.numericPrecision)).toBe("12");
      expect(String(column.numericScale)).toBe("3");
    }

    const [unitColumn] = await prisma.$queryRaw<Array<{ columnDefault: string }>>`
      SELECT COLUMN_DEFAULT AS columnDefault
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'unit'
    `;
    expect(unitColumn.columnDefault.replace(/^['"]|['"]$/g, "")).toBe("PIECE");
  });

  it("uses the required utf8mb4 Unicode collation for business tables", async () => {
    const collations = await prisma.$queryRaw<Array<{ tableName: string; collation: string }>>`
      SELECT TABLE_NAME AS tableName, TABLE_COLLATION AS collation
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_TYPE = 'BASE TABLE'
        AND TABLE_NAME <> '_prisma_migrations'
    `;
    expect(collations.length).toBeGreaterThan(0);
    for (const table of collations) {
      expect(table.collation.toLowerCase()).toBe("utf8mb4_unicode_ci");
    }
  });
});
