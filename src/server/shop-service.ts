import "server-only";

import { randomUUID } from "node:crypto";
import type { BusinessType, RecipeMode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MAIN_SHOP, shopDb, type ShopTransaction } from "@/lib/shop-db";
import { switchRecipeMode } from "@/server/services/usage-service";

/** What every new shop needs before its first sale. Returns the first product category. */
export async function setUpShop(transaction: ShopTransaction, businessName: string, businessType: BusinessType, recipeMode: RecipeMode = "EXACT") {
  await transaction.expenseCategory.createMany({
    data: ["General", "Rent", "Electricity", "Transport", "Other"].map((name) => ({ name, isSystem: true })),
  });
  await transaction.storeSettings.create({ data: { businessName, businessType, recipeMode, currency: "PKR", taxRate: "0" } });
  return transaction.category.create({ data: { name: "General" } });
}

/** Opens an empty private shop and returns its id. */
export async function openShop(businessName: string, businessType: BusinessType, recipeMode?: RecipeMode) {
  const shopId = `shop_${randomUUID().slice(0, 30)}`;
  await shopDb(shopId).$transaction((transaction) => setUpShop(transaction, businessName, businessType, recipeMode));
  return shopId;
}

/** Every real shop: the main one and those opened for an admin. Demo shops are not included. */
export async function listShops() {
  const shops = await prisma.storeSettings.findMany({
    where: { NOT: { shopId: { startsWith: "demo_" } } },
    select: { shopId: true, businessName: true, businessType: true, recipeMode: true },
    orderBy: { id: "asc" },
  });
  const main = shops.find((shop) => shop.shopId === MAIN_SHOP);
  return [
    { id: MAIN_SHOP, name: main?.businessName || "Main shop", businessType: main?.businessType ?? "MART", recipeMode: main?.recipeMode ?? "EXACT" },
    ...shops.filter((shop) => shop !== main).map((shop) => ({ id: shop.shopId, name: shop.businessName || "Unnamed shop", businessType: shop.businessType, recipeMode: shop.recipeMode })),
  ];
}

/** What kind of business a shop is. Decides which pages everyone in it gets. */
export async function shopType(shopId: string): Promise<{ businessType: BusinessType; recipeMode: RecipeMode }> {
  const settings = await prisma.storeSettings.findUnique({ where: { shopId }, select: { businessType: true, recipeMode: true } });
  return settings ?? { businessType: "MART", recipeMode: "EXACT" };
}

export async function setShopType(shopId: string, businessType?: BusinessType, recipeMode?: RecipeMode) {
  const before = await shopType(shopId);
  const kind = { businessType: businessType ?? before.businessType, recipeMode: recipeMode ?? before.recipeMode };
  if (kind.businessType === before.businessType && kind.recipeMode === before.recipeMode) return;
  await prisma.storeSettings.upsert({ where: { shopId }, create: { shopId, ...kind }, update: kind });
  if (kind.recipeMode !== before.recipeMode) {
    await shopDb(shopId).$transaction((transaction) => switchRecipeMode(transaction, kind.recipeMode), { timeout: 30_000 });
  }
}
