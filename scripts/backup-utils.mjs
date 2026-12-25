import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { z } from "zod";

const { Prisma } = createRequire(import.meta.url)("@prisma/client");
const Decimal = Prisma.Decimal;

export const backupModels = [
  ["users", "user"],
  ["voiceDrafts", "voiceDraft"],
  ["voiceRequestLogs", "voiceRequestLog"],
  ["categories", "category"],
  ["customers", "customer"],
  ["customerAliases", "customerAlias"],
  ["products", "product"],
  ["productAliases", "productAlias"],
  ["orders", "order"],
  ["orderItems", "orderItem"],
  ["customerPayments", "customerPayment"],
  ["ledgerEntries", "ledgerEntry"],
  ["suppliers", "supplier"],
  ["purchases", "purchase"],
  ["purchaseItems", "purchaseItem"],
  ["supplierPayments", "supplierPayment"],
  ["stockMovements", "stockMovement"],
  ["expenseCategories", "expenseCategory"],
  ["expenseCategoryAliases", "expenseCategoryAlias"],
  ["expenses", "expense"],
  ["recurringExpenses", "recurringExpense"],
  ["settings", "storeSettings"],
  ["systemSettings", "systemSettings"],
  ["usageSessions", "usageSession"],
  ["userMessages", "userMessage"],
  ["materials", "material"],
  ["materialEntries", "materialEntry"],
  ["materialUses", "materialUse"],
  ["recipeItems", "recipeItem"],
  ["productPhotos", "productPhoto"],
];

export const databaseTableNames = {
  users: "users",
  voiceDrafts: "voice_drafts",
  voiceRequestLogs: "voice_request_logs",
  categories: "categories",
  customers: "customers",
  customerAliases: "customer_aliases",
  products: "products",
  productAliases: "product_aliases",
  orders: "orders",
  orderItems: "order_items",
  customerPayments: "customer_payments",
  ledgerEntries: "ledger_entries",
  suppliers: "suppliers",
  purchases: "purchases",
  purchaseItems: "purchase_items",
  supplierPayments: "supplier_payments",
  stockMovements: "stock_movements",
  expenseCategories: "expense_categories",
  expenseCategoryAliases: "expense_category_aliases",
  expenses: "expenses",
  recurringExpenses: "recurring_expenses",
  settings: "settings",
  systemSettings: "system_settings",
  usageSessions: "usage_sessions",
  userMessages: "user_messages",
  materials: "materials",
  materialEntries: "material_entries",
  materialUses: "material_uses",
  recipeItems: "recipe_items",
  productPhotos: "product_photos",
};

const optionalPhase1Tables = new Set([
  "customers",
  "customerAliases",
  "customerPayments",
  "ledgerEntries",
  "productAliases",
  "expenseCategoryAliases",
  "voiceDrafts",
  "voiceRequestLogs",
  "systemSettings",
  "usageSessions",
  "userMessages",
  "materials",
  "materialEntries",
  "materialUses",
  "recipeItems",
  "productPhotos",
]);

const decimalFields = {
  products: ["price", "costPrice", "stock", "reorderLevel", "recipeYield"],
  materials: ["stock", "reorderLevel", "averageCost", "lastCost", "previousCost"],
  materialEntries: ["quantity", "unitCost", "total", "periodUsed"],
  materialUses: ["sold", "share"],
  recipeItems: ["quantity", "typedQuantity", "share"],
  customers: ["openingBalance"],
  orders: ["subtotal", "discount", "tax", "total", "paidAmount"],
  orderItems: ["quantity", "unitPrice", "costPrice"],
  suppliers: ["balanceOwed"],
  purchases: ["subtotal", "total", "amountPaid"],
  purchaseItems: ["quantity", "returnedQuantity", "costPrice"],
  supplierPayments: ["amount"],
  customerPayments: ["amount"],
  ledgerEntries: ["amount"],
  stockMovements: ["quantity", "unitCost"],
  expenses: ["amount"],
  recurringExpenses: ["amount"],
  settings: ["taxRate"],
};

const booleanFields = {
  users: ["isActive", "isDemo", "isSuperAdmin"],
  systemSettings: ["demoEnabled"],
  categories: [],
  products: ["isActive", "trackStock", "isSystem", "madeToOrder"],
  materials: ["isActive"],
  customers: ["archived"],
  orders: [],
  orderItems: ["madeToOrder"],
  suppliers: ["isActive"],
  purchases: [],
  purchaseItems: [],
  supplierPayments: [],
  stockMovements: [],
  expenseCategories: ["isSystem"],
  expenses: [],
  recurringExpenses: ["isActive"],
  settings: [],
};

export const restoreOrder = [
  "users",
  "voiceDrafts",
  "voiceRequestLogs",
  "categories",
  "customers",
  "suppliers",
  "expenseCategories",
  "settings",
  "products",
  "customerAliases",
  "productAliases",
  "orders",
  "purchases",
  "recurringExpenses",
  "supplierPayments",
  "customerPayments",
  "ledgerEntries",
  "stockMovements",
  "orderItems",
  "purchaseItems",
  "expenseCategoryAliases",
  "expenses",
  "systemSettings",
  "usageSessions",
  "userMessages",
  "materials",
  "materialEntries",
  "materialUses",
  "recipeItems",
  "productPhotos",
];

export function canonicalizeTables(tables) {
  return Object.fromEntries(backupModels.map(([name]) => [
    name,
    [...(tables[name] ?? [])].sort((left, right) => String(left.id).localeCompare(String(right.id))),
  ]));
}

export function normalizeDatabaseRows(tableName, rows, databaseColumns) {
  const columns = new Set(databaseColumns);
  const defaults = {
    customers: { openingBalance: "0.00", voiceDraftId: null },
    products: { isSystem: false },
    orders: { voiceDraftId: null },
    stockMovements: { source: "pos", voiceDraftId: null },
    customerPayments: { voiceDraftId: null, voidedAt: null, voidedById: null },
    ledgerEntries: { voiceDraftId: null },
    expenses: { voiceDraftId: null, voidedAt: null, voidedById: null },
  }[tableName] ?? {};
  for (const [column, value] of Object.entries(defaults)) {
    if (columns.has(column)) continue;
    columns.add(column);
    rows = rows.map((row) => ({ ...row, [column]: value }));
  }
  if (tableName === "products" && !columns.has("unit")) {
    columns.add("unit");
    rows = rows.map((row) => ({ ...row, unit: "PIECE" }));
  }
  if (tableName === "products" && !columns.has("trackStock")) {
    columns.add("trackStock");
    rows = rows.map((row) => ({ ...row, trackStock: true }));
  }
  if (tableName === "orders") {
    for (const [column, value] of [
      ["customerId", null],
      ["paidAmount", undefined],
      ["source", "pos"],
    ]) {
      if (columns.has(column)) continue;
      columns.add(column);
      rows = rows.map((row) => ({
        ...row,
        [column]: column === "paidAmount"
          ? ["CASH", "CARD"].includes(String(row.paymentMethod)) ? String(row.total) : "0.00"
          : value,
      }));
    }
  }
  if (tableName === "expenses" && !columns.has("source")) {
    columns.add("source");
    rows = rows.map((row) => ({ ...row, source: "pos" }));
  }
  const decimalColumnNames = decimalFields[tableName] ?? [];
  return rows.map((row) => {
    const normalized = { ...row };
    for (const column of decimalColumnNames) {
      if (Object.prototype.hasOwnProperty.call(normalized, column) && normalized[column] !== null) {
        normalized[column] = new Decimal(String(normalized[column]));
      }
    }
    for (const column of booleanFields[tableName] ?? []) {
      if (Object.prototype.hasOwnProperty.call(normalized, column) && normalized[column] !== null) {
        normalized[column] = normalized[column] === true || normalized[column] === 1 || normalized[column] === "1";
      }
    }
    for (const key of Object.keys(normalized)) {
      if (!columns.has(key)) throw new Error("Database row contains an unexpected column.");
    }
    return encodeSnapshotValue(normalized);
  });
}

export async function readDatabaseSnapshotTables(prisma) {
  return prisma.$transaction(async (transaction) => {
    const columnRows = await transaction.$queryRaw`
      SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
      ORDER BY TABLE_NAME, ORDINAL_POSITION
    `;
    const columnsByTable = new Map();
    for (const column of columnRows) {
      const current = columnsByTable.get(column.tableName) ?? [];
      current.push(column.columnName);
      columnsByTable.set(column.tableName, current);
    }
    const tables = {};
    for (const [tableName] of backupModels) {
      const sqlTable = databaseTableNames[tableName];
      if (!sqlTable || !/^[a-z_]+$/.test(sqlTable)) throw new Error("Unknown Prisma table in backup configuration.");
      const columns = columnsByTable.get(sqlTable);
      if (!columns && optionalPhase1Tables.has(tableName)) {
        tables[tableName] = [];
        continue;
      }
      if (!columns) throw new Error("Database is missing a required Prisma table.");
      const rows = await transaction.$queryRawUnsafe(`SELECT * FROM \`${sqlTable}\``);
      tables[tableName] = normalizeDatabaseRows(tableName, rows, columns);
    }
    return canonicalizeTables(tables);
  }, { isolationLevel: "RepeatableRead", timeout: 300000 });
}

const snapshotSchema = z.object({
  formatVersion: z.literal(2),
  schemaSha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string().datetime({ offset: true }),
  tableCounts: z.record(z.string(), z.number().int().nonnegative()),
  totals: z.object({
    orderCount: z.number().int().nonnegative(),
    orderTotalSum: z.string(),
    stockQuantitySum: z.string(),
    orderItemQuantityUnitPriceSum: z.string(),
    supplierBalanceSum: z.string(),
    expenseTotalSum: z.string(),
  }),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

export function encodeSnapshotValue(value) {
  if (value instanceof Date) {
    return { $posBackupType: "datetime", value: value.toISOString() };
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return { $posBackupType: "bytes", value: Buffer.from(value).toString("base64") };
  }
  if (value instanceof Decimal) {
    return value.toFixed();
  }
  if (Array.isArray(value)) return value.map(encodeSnapshotValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeSnapshotValue(item)]));
  }
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new Error("Backup data contains a non-integer JavaScript number; refusing possible precision loss.");
  }
  return value;
}

export function decodeSnapshotValue(value) {
  if (Array.isArray(value)) return value.map(decodeSnapshotValue);
  if (value && typeof value === "object") {
    if (value.$posBackupType === "datetime" && typeof value.value === "string") {
      const date = new Date(value.value);
      if (Number.isNaN(date.getTime())) throw new Error("Backup contains an invalid DateTime.");
      return date;
    }
    if (value.$posBackupType === "bytes" && typeof value.value === "string") {
      return Buffer.from(value.value, "base64");
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decodeSnapshotValue(item)]));
  }
  return value;
}

export async function restoreSnapshotRowsWithSql(prisma, tables, { requireLegacySchema = false } = {}) {
  const columns = await prisma.$queryRaw`
    SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, DATA_TYPE AS dataType,
      ORDINAL_POSITION AS ordinalPosition, IS_NULLABLE AS isNullable,
      COLUMN_DEFAULT AS columnDefault, EXTRA AS extra
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
    ORDER BY TABLE_NAME, ORDINAL_POSITION
  `;
  const tableColumns = new Map();
  for (const column of columns) {
    const values = tableColumns.get(column.tableName) ?? [];
    values.push(column);
    tableColumns.set(column.tableName, values);
  }
  const oldQuantityColumns = [
    ["products", "stock"],
    ["products", "reorderLevel"],
    ["order_items", "quantity"],
    ["purchase_items", "quantity"],
    ["purchase_items", "returnedQuantity"],
    ["stock_movements", "quantity"],
  ];

  if (requireLegacySchema) {
    const phase1OnlyTables = [
      "customers",
      "customerAliases",
      "customerPayments",
      "ledgerEntries",
      "productAliases",
      "expenseCategoryAliases",
    ];
    if (phase1OnlyTables.some((tableName) => (tables[tableName] ?? []).length > 0) ||
        (tables.orders ?? []).some((order) =>
          (Object.hasOwn(order, "customerId") && order.customerId !== null) ||
          order.paymentMethod === "CREDIT" ||
          order.status === "VOIDED" ||
          (Object.hasOwn(order, "voiceDraftId") && order.voiceDraftId !== null) ||
          (Object.hasOwn(order, "source") && order.source !== "pos") ||
          (Object.hasOwn(order, "paidAmount") &&
            new Decimal(String(order.paidAmount)).neq(String(order.total)))) ||
        (tables.products ?? []).some((product) => product.trackStock === false || product.isSystem === true) ||
        (tables.customers ?? []).some((customer) =>
          (Object.hasOwn(customer, "openingBalance") && !new Decimal(String(customer.openingBalance)).isZero()) ||
          (Object.hasOwn(customer, "voiceDraftId") && customer.voiceDraftId !== null)) ||
        (tables.voiceDrafts ?? []).length > 0 ||
        (tables.voiceRequestLogs ?? []).length > 0 ||
        (tables.stockMovements ?? []).some((movement) => movement.source === "voice") ||
        (tables.customerPayments ?? []).some((payment) =>
          (Object.hasOwn(payment, "voiceDraftId") && payment.voiceDraftId !== null) ||
          (Object.hasOwn(payment, "voidedAt") && payment.voidedAt !== null)) ||
        (tables.ledgerEntries ?? []).some((entry) => Object.hasOwn(entry, "voiceDraftId") && entry.voiceDraftId !== null) ||
        (tables.expenses ?? []).some((expense) =>
          (Object.hasOwn(expense, "voiceDraftId") && expense.voiceDraftId !== null) ||
          (Object.hasOwn(expense, "voidedAt") && expense.voidedAt !== null)) ||
        (tables.expenses ?? []).some((expense) =>
          Object.hasOwn(expense, "source") && expense.source !== "pos")) {
      throw new Error("Pre-Phase 0 restore cannot preserve customer-credit or voice-created records.");
    }

    const productColumns = tableColumns.get("products") ?? [];
    if (productColumns.some((column) => column.columnName === "unit")) {
      throw new Error("Restore target is not the pre-Phase 0 schema.");
    }
    for (const [tableName, columnName] of oldQuantityColumns) {
      const column = tableColumns.get(tableName)?.find((item) => item.columnName === columnName);
      if (!column || !["tinyint", "smallint", "mediumint", "int", "bigint"].includes(String(column.dataType).toLowerCase())) {
        throw new Error("Restore target does not have the pre-Phase 0 integer quantity schema.");
      }
    }
  }

  for (const tableName of Object.keys(tables)) {
    const sqlTable = databaseTableNames[tableName];
    const definitions = tableColumns.get(sqlTable);
    if (requireLegacySchema && !definitions && (tables[tableName] ?? []).length === 0) continue;
    if (!sqlTable || !/^[a-z_]+$/.test(sqlTable) || !definitions) {
      throw new Error("Restore target is missing a required Prisma table.");
    }
    const [count] = await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS rowCount FROM \`${sqlTable}\``);
    if (Number(count.rowCount) !== 0) throw new Error("Restore target must have empty business tables.");
  }

  const valueForColumn = (value, definition) => {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString().replace("T", " ").replace("Z", "");
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return Buffer.from(value);
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
      throw new Error("Refusing to restore a non-integer JavaScript number.");
    }
    if (["tinyint", "smallint", "mediumint", "int", "bigint"].includes(String(definition.dataType).toLowerCase()) &&
        typeof value === "string" && !new Decimal(value).isInteger()) {
      throw new Error("Integer quantity data contains a fractional value.");
    }
    if (value && typeof value === "object") throw new Error("Unsupported structured database field in backup.");
    return value;
  };

  await prisma.$transaction(async (transaction) => {
    for (const tableName of restoreOrder) {
      const sqlTable = databaseTableNames[tableName];
      const definitions = tableColumns.get(sqlTable);
      const rows = (tables[tableName] ?? []).map(decodeSnapshotValue);
      if (requireLegacySchema && !definitions && rows.length === 0) continue;
      if (!definitions) throw new Error("Restore target is missing a required Prisma table.");
      const allowedColumns = new Set(definitions.map((column) => column.columnName));
      const extraFields = new Set(rows.flatMap((row) =>
        Object.keys(row).filter((key) => !allowedColumns.has(key))));
      const legacyFields = {
        customers: new Set(["openingBalance", "voiceDraftId"]),
        products: new Set(["unit", "trackStock", "isSystem"]),
        orders: new Set(["customerId", "paidAmount", "source", "voiceDraftId"]),
        stockMovements: new Set(["source", "voiceDraftId"]),
        customerPayments: new Set(["voiceDraftId", "voidedAt", "voidedById"]),
        ledgerEntries: new Set(["voiceDraftId"]),
        expenses: new Set(["source", "voiceDraftId", "voidedAt", "voidedById"]),
      }[tableName] ?? new Set();
      if (extraFields.size && !(requireLegacySchema &&
          [...extraFields].every((field) => legacyFields.has(field)))) {
        throw new Error("Backup contains fields not supported by the restore schema.");
      }
      const selectedColumns = definitions
        .filter((column) => rows.some((row) => Object.prototype.hasOwnProperty.call(row, column.columnName)))
        .map((column) => column.columnName);
      if (rows.some((row) => selectedColumns.some((name) => !Object.prototype.hasOwnProperty.call(row, name)))) {
        throw new Error("Backup is missing a column required by the restore schema.");
      }
      if (rows.length === 0) continue;

      const quotedTable = `\`${sqlTable}\``;
      const quotedColumns = selectedColumns.map((column) => {
        if (!/^[A-Za-z0-9_]+$/.test(column)) throw new Error("Unsafe database column identifier.");
        return `\`${column}\``;
      }).join(", ");
      for (let offset = 0; offset < rows.length; offset += 4) {
        const batch = rows.slice(offset, offset + 4);
        const rowSlots = `(${selectedColumns.map(() => "?").join(", ")})`;
        const sql = `INSERT INTO ${quotedTable} (${quotedColumns}) VALUES ${batch.map(() => rowSlots).join(", ")}`;
        const values = batch.flatMap((row) => selectedColumns.map((name) => {
          const definition = definitions.find((column) => column.columnName === name);
          return valueForColumn(row[name], definition);
        }));
        await transaction.$executeRawUnsafe(sql, ...values);
      }
    }
  }, { timeout: 300000 });
}

function sumDecimals(values) {
  return values.reduce((total, value) => total.plus(new Decimal(String(value ?? "0"))), new Decimal(0));
}

export function computeBackupSummary(tables) {
  const orders = tables.orders ?? [];
  const products = tables.products ?? [];
  const orderItems = tables.orderItems ?? [];
  const suppliers = tables.suppliers ?? [];
  const expenses = tables.expenses ?? [];
  const extendedItemTotal = orderItems.reduce(
    (total, item) => total.plus(new Decimal(String(item.quantity ?? "0")).mul(String(item.unitPrice ?? "0"))),
    new Decimal(0),
  );
  return {
    tableCounts: Object.fromEntries(backupModels.map(([name]) => [name, (tables[name] ?? []).length])),
    totals: {
      orderCount: orders.length,
      orderTotalSum: sumDecimals(orders.map((order) => order.total)).toFixed(2),
      stockQuantitySum: sumDecimals(products.map((product) => product.stock)).toFixed(3),
      orderItemQuantityUnitPriceSum: extendedItemTotal.toFixed(5),
      supplierBalanceSum: sumDecimals(suppliers.map((supplier) => supplier.balanceOwed)).toFixed(2),
      expenseTotalSum: sumDecimals(expenses.map((expense) => expense.amount)).toFixed(2),
    },
  };
}

export async function computeDatabaseTotals(prisma) {
  const [row] = await prisma.$queryRaw`
    SELECT
      (SELECT COUNT(*) FROM orders) AS orderCount,
      (SELECT COALESCE(SUM(total), 0) FROM orders) AS orderTotalSum,
      (SELECT COALESCE(SUM(stock), 0) FROM products) AS stockQuantitySum,
      (SELECT COALESCE(SUM(quantity * unitPrice), 0) FROM order_items) AS orderItemQuantityUnitPriceSum,
      (SELECT COALESCE(SUM(balanceOwed), 0) FROM suppliers) AS supplierBalanceSum,
      (SELECT COALESCE(SUM(amount), 0) FROM expenses) AS expenseTotalSum
  `;
  const decimalText = (value, places) => new Decimal(value.toString()).toFixed(places);
  return {
    orderCount: Number(row.orderCount),
    orderTotalSum: decimalText(row.orderTotalSum, 2),
    stockQuantitySum: decimalText(row.stockQuantitySum, 3),
    orderItemQuantityUnitPriceSum: decimalText(row.orderItemQuantityUnitPriceSum, 5),
    supplierBalanceSum: decimalText(row.supplierBalanceSum, 2),
    expenseTotalSum: decimalText(row.expenseTotalSum, 2),
  };
}

export function assertSnapshotCountsAndTotals(snapshot) {
  const summary = computeBackupSummary(snapshot.tables);
  if (JSON.stringify(summary.tableCounts) !== JSON.stringify(snapshot.tableCounts)) {
    throw new Error("Backup table row counts do not match the recorded counts.");
  }
  if (JSON.stringify(summary.totals) !== JSON.stringify(snapshot.totals)) {
    throw new Error("Backup totals do not match the recorded totals.");
  }
  return summary;
}

export async function verifyBackup(inputPath, { expectedSchemaSha256, requireRecent = false } = {}) {
  const path = resolve(inputPath);
  const contents = await readFile(path);
  let value;
  try {
    value = JSON.parse(contents.toString("utf8"));
  } catch {
    throw new Error("Backup file is not valid JSON.");
  }
  const parsed = snapshotSchema.safeParse(value);
  if (!parsed.success) throw new Error("Backup format is invalid or predates the verified format.");
  const snapshot = parsed.data;
  snapshot.tables = canonicalizeTables(snapshot.tables);
  const tableNames = backupModels.map(([name]) => name).sort();
  if (Object.keys(snapshot.tables).sort().join("\n") !== tableNames.join("\n") ||
      Object.keys(snapshot.tableCounts).sort().join("\n") !== tableNames.join("\n")) {
    throw new Error("Backup does not contain exactly the expected tables.");
  }
  assertSnapshotCountsAndTotals(snapshot);
  if (expectedSchemaSha256 && snapshot.schemaSha256 !== expectedSchemaSha256) {
    throw new Error("Backup schema fingerprint does not match the current Prisma schema.");
  }
  const hash = createHash("sha256").update(contents).digest("hex");
  let recordedHash;
  try {
    recordedHash = (await readFile(`${path}.sha256`, "utf8")).trim().split(/\s+/)[0];
  } catch {
    throw new Error("Backup has no recorded SHA-256 sidecar; create a fresh backup.");
  }
  if (!/^[a-f0-9]{64}$/i.test(recordedHash) || hash !== recordedHash.toLowerCase()) {
    throw new Error("Backup SHA-256 verification failed.");
  }
  const createdAt = new Date(snapshot.createdAt);
  const ageMs = Date.now() - createdAt.getTime();
  if (requireRecent && (ageMs < 0 || ageMs > 24 * 60 * 60 * 1000)) {
    throw new Error("Verified backup must be no more than 24 hours old.");
  }
  const fileStats = await stat(path);
  return { path, sizeBytes: fileStats.size, hash, snapshot, ageMs };
}

export async function findLatestVerifiedBackup(directory, options = {}) {
  let candidates;
  try {
    candidates = (await readdir(directory))
      .filter((name) => /^generic-soft-.*\.json$/.test(name))
      .map((name) => resolve(directory, name));
  } catch {
    throw new Error("No backup directory exists. Create and verify a fresh backup first.");
  }
  if (candidates.length === 0) throw new Error("No backup file exists. Create and verify a fresh backup first.");
  const withStats = await Promise.all(candidates.map(async (path) => ({ path, modified: (await stat(path)).mtimeMs })));
  withStats.sort((left, right) => right.modified - left.modified);
  return verifyBackup(withStats[0].path, { ...options, requireRecent: true });
}

export function formatBackupReport(verified) {
  const { snapshot, path, sizeBytes, hash } = verified;
  const tableCounts = Object.fromEntries(
    backupModels.map(([name]) => [name, snapshot.tableCounts[name]]),
  );
  return {
    file: path,
    sizeBytes,
    sha256: hash,
    tableCounts,
    totals: snapshot.totals,
  };
}

export function hashText(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function backupSidecarContents(hash, path) {
  return `${hash}  ${basename(path)}\n`;
}
