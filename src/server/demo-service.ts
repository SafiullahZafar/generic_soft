import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { MAIN_SHOP, shopDb } from "@/lib/shop-db";
import { getSystemSettings } from "@/lib/system-settings";
import { setUpShop } from "@/server/shop-service";
import { aliasRows } from "@/server/services/aliases";

/** New demos one network may start per day; clearing the browser would otherwise reset the limits for ever. */
const DEMOS_PER_NETWORK_PER_DAY = 10;

const sampleProducts = [
  { name: "Chips", aliases: ["چپس"], price: "50", costPrice: "40", stock: "100", unit: "PIECE", image: "🍟" },
  { name: "Cocola", aliases: ["cola", "کوکولا"], price: "120", costPrice: "100", stock: "60", unit: "PIECE", image: "🥤" },
  { name: "Soap", aliases: ["sabun", "صابن"], price: "90", costPrice: "70", stock: "40", unit: "PIECE", image: "🧼" },
  { name: "Sugar", aliases: ["cheeni", "چینی"], price: "150", costPrice: "135", stock: "50", unit: "KG", image: "🍚" },
  { name: "Milk", aliases: ["doodh", "دودھ"], price: "220", costPrice: "200", stock: "30", unit: "LITER", image: "🥛" },
] as const;

export class DemoError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "DemoError";
  }
}

function networkId(request: Request) {
  // The last address is the one our own proxy added; earlier ones can be made up by the visitor.
  const address = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return address ? createHash("sha256").update(`${process.env.AUTH_SECRET}:${address}`).digest("hex") : null;
}

/** Starts a demo: a new numbered user with a small private shop. */
export async function startDemo(request: Request) {
  const { demoEnabled } = await getSystemSettings();
  if (!demoEnabled) throw new DemoError("The demo is closed at the moment.", 403);
  const demoOrigin = networkId(request);
  if (demoOrigin) {
    const today = await prisma.user.count({
      where: { demoOrigin, createdAt: { gt: new Date(Date.now() - 24 * 3_600_000) } },
    });
    if (today >= DEMOS_PER_NETWORK_PER_DAY) {
      throw new DemoError("Too many demos were started from your network today. Please try again tomorrow.", 429);
    }
  }
  const { demoCounter } = await prisma.systemSettings.update({ where: { id: 1 }, data: { demoCounter: { increment: 1 } } });
  const shopId = `demo_${randomUUID().slice(0, 30)}`;
  return shopDb(shopId).$transaction(async (transaction) => {
    const category = await setUpShop(transaction, "Demo Shop");
    for (const { aliases, ...product } of sampleProducts) {
      await transaction.product.create({
        data: { ...product, sku: `DEMO-${product.name.toUpperCase()}`, categoryId: category.id, aliases: { create: aliasRows([...aliases]) } },
      });
    }
    return transaction.user.create({
      data: {
        name: `demo_${demoCounter}`,
        email: `demo_${demoCounter}@demo.invalid`,
        // Not a valid hash, so no password can ever match it.
        passwordHash: "demo",
        role: "ADMIN",
        isDemo: true,
        demoOrigin,
      },
    });
  });
}

/** Removes a demo user together with everything in their private shop. */
export async function deleteDemo(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new DemoError("User not found.", 404);
  const { shopId } = user;
  if (!user.isDemo || shopId === MAIN_SHOP || !shopId.startsWith("demo_")) {
    throw new DemoError("Only demo shops can be removed this way.", 409);
  }
  await prisma.$transaction(async (transaction) => {
    await transaction.ledgerEntry.deleteMany({ where: { shopId } });
    await transaction.customerPayment.deleteMany({ where: { shopId } });
    await transaction.order.deleteMany({ where: { shopId } });
    await transaction.supplierPayment.deleteMany({ where: { supplier: { shopId } } });
    await transaction.purchase.deleteMany({ where: { shopId } });
    await transaction.supplier.deleteMany({ where: { shopId } });
    await transaction.stockMovement.deleteMany({ where: { shopId } });
    await transaction.expense.deleteMany({ where: { shopId } });
    await transaction.recurringExpense.deleteMany({ where: { shopId } });
    await transaction.expenseCategory.deleteMany({ where: { shopId } });
    await transaction.product.deleteMany({ where: { shopId } });
    await transaction.category.deleteMany({ where: { shopId } });
    await transaction.customer.deleteMany({ where: { shopId } });
    await transaction.storeSettings.deleteMany({ where: { shopId } });
    await transaction.voiceDraft.deleteMany({ where: { user: { shopId } } });
    await transaction.user.deleteMany({ where: { shopId } });
  }, { timeout: 30_000 });
}
