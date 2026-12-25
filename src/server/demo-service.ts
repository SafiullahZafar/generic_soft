import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { BusinessType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MAIN_SHOP, shopDb, type ShopTransaction } from "@/lib/shop-db";
import { getSystemSettings } from "@/lib/system-settings";
import { dishInput, materialInput } from "@/lib/validation";
import { createMaterial, saveDish } from "@/server/services/material-service";
import { setShopType, setUpShop } from "@/server/shop-service";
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

/** The sample dishes: chicken burger and fries, with what they are made of. */
const sampleMaterials = [
  { name: "Chicken", unit: "KG", quantity: 10, total: 6500 },
  { name: "Burger bun", unit: "PIECE", quantity: 100, total: 2500 },
  { name: "Potato", unit: "KG", quantity: 20, total: 1600 },
  { name: "Cooking oil", unit: "LITER", quantity: 10, total: 5200 },
] as const;
const sampleDishes = [
  { name: "Chicken burger", price: 350, image: "🍔", aliases: ["burger", "برگر"], makes: 1, recipe: { Chicken: 0.15, "Burger bun": 1, "Cooking oil": 0.03 } },
  { name: "Fries", price: 180, image: "🍟", aliases: ["chips", "فرائز"], makes: 4, recipe: { Potato: 1, "Cooking oil": 0.2 } },
] as const;

/** Gives a demo shop the samples of its kind, unless it already has some. */
async function addSamples(transaction: ShopTransaction, businessType: BusinessType, userId: string) {
  const category = await transaction.category.findFirstOrThrow({ orderBy: { id: "asc" } });
  const kitchen = businessType === "KITCHEN";
  const names = new Set((await transaction.product.findMany({ select: { name: true } })).map((product) => product.name));
  for (const { aliases, ...product } of sampleProducts) {
    if (names.has(product.name) || (kitchen && product.name !== "Cocola")) continue;
    await transaction.product.create({
      data: { ...product, sku: `DEMO-${product.name.toUpperCase()}`, categoryId: category.id, aliases: { create: aliasRows([...aliases]) } },
    });
  }
  if (!kitchen || await transaction.material.count()) return;
  const ids = new Map<string, number>();
  for (const { name, unit, quantity, total } of sampleMaterials) {
    const material = await createMaterial(transaction, materialInput.parse({ name, unit, quantity, total }), userId);
    ids.set(name, material.id);
  }
  for (const { image, aliases, recipe, ...dish } of sampleDishes) {
    if (names.has(dish.name)) continue;
    const ingredients = Object.entries(recipe).map(([name, quantity]) => ({ materialId: ids.get(name), quantity }));
    const { id } = await saveDish(transaction, dishInput.parse({ ...dish, category: category.name, ingredients }));
    await transaction.product.update({ where: { id }, data: { image, aliases: { create: aliasRows([...aliases]) } } });
  }
}

/** Shows a returning visitor the other kind of shop. What they did before stays. */
export async function switchDemo(user: { id: string; shopId: string }, businessType: BusinessType) {
  await setShopType(user.shopId, businessType);
  await shopDb(user.shopId).$transaction((transaction) => addSamples(transaction, businessType, user.id), { timeout: 20_000 });
}

/** Starts a demo: a new numbered user with a small private shop. */
export async function startDemo(request: Request, businessType: BusinessType) {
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
    await setUpShop(transaction, "Demo Shop", businessType);
    const user = await transaction.user.create({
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
    await addSamples(transaction, businessType, user.id);
    return user;
  }, { timeout: 20_000 });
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
    await transaction.materialEntry.deleteMany({ where: { shopId } });
    await transaction.material.deleteMany({ where: { shopId } });
    await transaction.category.deleteMany({ where: { shopId } });
    await transaction.customer.deleteMany({ where: { shopId } });
    await transaction.storeSettings.deleteMany({ where: { shopId } });
    await transaction.voiceDraft.deleteMany({ where: { user: { shopId } } });
    await transaction.user.deleteMany({ where: { shopId } });
  }, { timeout: 30_000 });
}
