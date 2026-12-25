import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** The real shop. Every demo visitor gets a shop id of their own. */
export const MAIN_SHOP = "main";

/**
 * Tables that carry a shopId. Their child rows (order items, aliases, recipes, supplier payments) are only
 * reached through them, so they need none.
 */
const SHOP_MODELS = new Set<string>([
  "User", "Customer", "Category", "Product", "Order", "Supplier", "Purchase", "StockMovement",
  "ExpenseCategory", "CustomerPayment", "LedgerEntry", "Expense", "RecurringExpense", "StoreSettings",
  "Material", "MaterialEntry",
]);
const FILTERED = new Set([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate",
  "groupBy", "update", "updateMany", "delete", "deleteMany",
]);

type AnyArgs = { where?: Record<string, unknown>; data?: unknown };

/**
 * A database client that can only see and change one shop. All request code must use this one, so
 * one shop's data can never appear in another, even when a query forgets to ask for it.
 */
export function shopDb(shopId: string): PrismaClient {
  if (!shopId) throw new Error("A shop id is required.");
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!SHOP_MODELS.has(model)) return query(args);
          const scoped = { ...(args as AnyArgs) };
          if (FILTERED.has(operation)) {
            scoped.where = { ...scoped.where, shopId };
            if (operation.startsWith("update")) scoped.data = { ...(scoped.data as object), shopId };
          } else if (operation === "create") {
            scoped.data = { ...(scoped.data as object), shopId };
          } else if (operation === "createMany") {
            const rows = Array.isArray(scoped.data) ? scoped.data : [scoped.data];
            scoped.data = rows.map((row: object) => ({ ...row, shopId }));
          } else {
            throw new Error(`${operation} on ${model} is not available inside a shop.`);
          }
          return query(scoped as typeof args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

export type ShopTransaction = Prisma.TransactionClient;
