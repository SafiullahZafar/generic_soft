import { Prisma } from "@prisma/client";
import { decimal, money } from "@/lib/decimal-math";
import { UserError } from "@/lib/user-error";
import type { z } from "zod";
import type { dishInput, materialBuyInput, materialEntryInput, materialInput } from "@/lib/validation";
import { findOrCreateCategory } from "@/server/services/product-service";
import { applyAverage, checkPeriodOpen, finishMaterial, learnsUse } from "@/server/services/usage-service";

type Client = Prisma.TransactionClient;

export class MaterialError extends UserError {}

const amount = (value: Prisma.Decimal) => value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

/** Price of one unit after buying more: what is left at the old price and the new goods, blended. */
export function blendedCost(stock: Prisma.Decimal, cost: Prisma.Decimal, bought: Prisma.Decimal, paid: Prisma.Decimal) {
  if (stock.lte(0)) return amount(paid.div(bought));
  return amount(stock.mul(cost).plus(paid).div(stock.plus(bought)));
}

export const recipeInclude = {
  recipe: { include: { material: true }, orderBy: { id: "asc" } },
} satisfies Prisma.ProductInclude;

type Recipe = {
  recipeYield: Prisma.Decimal;
  recipe: { quantity: Prisma.Decimal; material: { averageCost: Prisma.Decimal; stock: Prisma.Decimal } }[];
};

/** What the ingredients of one unit cost at today's average prices. */
export function dishCost(dish: Recipe) {
  return money(dish.recipe
    .reduce((sum, item) => sum.plus(item.quantity.mul(item.material.averageCost)), decimal(0))
    .div(dish.recipeYield));
}

/** Whether it is not known yet how much of some ingredient goes in, so the cost is not complete. */
export const isLearning = (dish: { recipe: { quantity: Prisma.Decimal }[] }) => dish.recipe.some((item) => item.quantity.isZero());

/** How many units the raw materials in stock are enough for, as far as the amounts are known. */
export function portionsLeft(dish: Recipe) {
  const portions = dish.recipe.filter((item) => !item.quantity.isZero()).map((item) => item.material.stock.mul(dish.recipeYield).div(item.quantity));
  return portions.length ? Prisma.Decimal.max(0, Prisma.Decimal.min(...portions)).floor() : decimal(0);
}

/** A product as the app shows it: a dish gets its cost and stock from its recipe, and no cost while part of it is unknown. */
export function presentProduct<T extends Recipe & { madeToOrder: boolean; costPrice: Prisma.Decimal | null; stock: Prisma.Decimal }>(product: T) {
  const { recipe, ...rest } = product;
  return product.madeToOrder ? { ...rest, costPrice: isLearning(product) ? null : dishCost(product), stock: portionsLeft({ ...product, recipe }) } : rest;
}

async function materialOrThrow(client: Client, id: number) {
  const material = await client.material.findFirst({ where: { id, isActive: true } });
  if (!material) throw new MaterialError("Raw material not found.", 404);
  return material;
}

function checkWhole(unit: string, name: string, quantity: Prisma.Decimal) {
  if (unit === "PIECE" && !quantity.isInteger()) throw new MaterialError(`${name} is counted in whole pieces.`, 422);
}

async function buyOne(client: Client, userId: string, id: number, quantity: Prisma.Decimal, total: Prisma.Decimal, date: Date, note?: string) {
  let material = await materialOrThrow(client, id);
  checkWhole(material.unit, material.name, quantity);
  // By the average it is used up, and now more is bought: the old one is finished, and lasted longer than expected.
  if (material.stock.lt(0) && await learnsUse(client) && await finishMaterial(client, material, decimal(0), userId, "Used up by the average")) {
    material = await materialOrThrow(client, id);
  }
  const entry = await client.materialEntry.create({
    data: { materialId: id, type: "BUY", quantity, unitCost: amount(total.div(quantity)), total, date, note, userId },
  });
  await client.material.update({
    where: { id },
    data: { stock: { increment: quantity }, averageCost: blendedCost(material.stock, material.averageCost, quantity, total) },
  });
  await refreshLastPrices(client, id);
  return entry.id;
}

/** Read from the entries, so it also stays right for back-dated and removed buys. */
async function refreshLastPrices(client: Client, materialId: number) {
  const [last, previous] = await client.materialEntry.findMany({
    where: { materialId, type: "BUY" },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: 2,
    select: { unitCost: true },
  });
  await client.material.update({
    where: { id: materialId },
    data: { lastCost: last?.unitCost ?? null, previousCost: previous?.unitCost ?? null },
  });
}

export async function createMaterial(client: Client, input: z.infer<typeof materialInput>, userId: string) {
  if (await client.material.findFirst({ where: { name: input.name, isActive: true } })) {
    throw new MaterialError(`${input.name} is already in your raw materials.`);
  }
  const material = await client.material.create({ data: { name: input.name, unit: input.unit, reorderLevel: input.reorderLevel } });
  if (input.quantity?.gt(0)) {
    await buyOne(client, userId, material.id, input.quantity, input.total ?? decimal(0), new Date());
  }
  return client.material.findUniqueOrThrow({ where: { id: material.id } });
}

/** One trip to the market: several materials, each with the amount paid for it. */
export async function buyMaterials(client: Client, input: z.infer<typeof materialBuyInput>, userId: string) {
  const entries: { materialId: number; entryId: number }[] = [];
  // Always in the same order, so two people saving together cannot block each other.
  for (const item of [...input.items].sort((a, b) => a.materialId - b.materialId)) {
    const entryId = await buyOne(client, userId, item.materialId, item.quantity, item.total, input.date, input.note);
    entries.push({ materialId: item.materialId, entryId });
  }
  return entries;
}

/** Records waste, or corrects the stock to what was really counted. */
export async function adjustMaterial(client: Client, id: number, input: z.infer<typeof materialEntryInput>, userId: string) {
  const material = await materialOrThrow(client, id);
  checkWhole(material.unit, material.name, input.quantity);
  if (input.type === "WASTE" && input.quantity.lte(0)) throw new MaterialError("Enter how much was wasted.", 422);
  if (input.type === "COUNT" && await learnsUse(client)) {
    const finished = await finishMaterial(client, material, input.quantity, userId, input.note);
    if (!finished) throw new MaterialError(`The software knows of no more ${material.name} than that. Enter what you bought first.`, 422);
    const { entryId, used, sold } = finished;
    return { materialId: id, entryId, use: { used, sold } };
  }
  const change = input.type === "WASTE" ? input.quantity.negated() : input.quantity.minus(material.stock);
  if (change.isZero()) return null;
  const entry = await client.materialEntry.create({
    data: { materialId: id, type: input.type, quantity: change, unitCost: material.averageCost, note: input.note, userId },
  });
  await client.material.update({ where: { id }, data: { stock: { increment: change } } });
  return { materialId: id, entryId: entry.id, use: null };
}

/** Takes back a wrong entry made by hand. Sales are changed through their order. */
export async function removeMaterialEntry(client: Client, materialId: number, entryId: number) {
  const material = await materialOrThrow(client, materialId);
  const entry = await client.materialEntry.findFirst({ where: { id: entryId, materialId } });
  if (!entry) throw new MaterialError("Entry not found.", 404);
  if (entry.type === "SALE" || entry.type === "RETURN") throw new MaterialError("This entry belongs to an order.");
  await checkPeriodOpen(client, entry);
  await client.materialEntry.delete({ where: { id: entryId } });
  let averageCost = material.averageCost;
  if (entry.type === "BUY") {
    const left = material.stock.minus(entry.quantity);
    const value = material.stock.mul(material.averageCost).minus(entry.total ?? 0);
    if (left.gt(0) && value.gt(0)) averageCost = amount(value.div(left));
  }
  await client.material.update({ where: { id: materialId }, data: { stock: { decrement: entry.quantity }, averageCost } });
  if (entry.type === "BUY") {
    await refreshLastPrices(client, materialId);
    const { lastCost, stock } = await client.material.findUniqueOrThrow({ where: { id: materialId } });
    // Nothing left to blend with, so the previous price is the best known one.
    if (stock.lte(0) && lastCost) await client.material.update({ where: { id: materialId }, data: { averageCost: lastCost } });
  }
  if (entry.type === "USED" && await learnsUse(client)) await applyAverage(client, materialId);
}

export async function removeMaterial(client: Client, id: number) {
  const material = await materialOrThrow(client, id);
  const used = await client.recipeItem.findFirst({ where: { materialId: id, product: { isActive: true } }, include: { product: { select: { name: true } } } });
  if (used) throw new MaterialError(`${material.name} is used in the recipe of ${used.product.name}. Change that recipe first.`);
  // Recipes of deleted products still point to it.
  if (await client.materialEntry.count({ where: { materialId: id } }) || await client.recipeItem.count({ where: { materialId: id } })) {
    await client.material.update({ where: { id }, data: { isActive: false } });
  } else {
    await client.material.delete({ where: { id } });
  }
}

/** Creates a dish, or saves changes to one. A ready product can be turned into a dish the same way. */
export async function saveDish(client: Client, input: z.infer<typeof dishInput>, productId?: number) {
  const materials = await client.material.findMany({
    where: { id: { in: input.ingredients.map((item) => item.materialId) }, isActive: true },
  });
  if (materials.length !== input.ingredients.length) throw new MaterialError("A raw material of this recipe no longer exists.", 422);
  const current = productId ? await client.product.findFirst({ where: { id: productId, isSystem: false, isActive: true }, include: { recipe: true } }) : null;
  if (productId && !current) throw new MaterialError("Product not found.", 404);
  if (current && !current.madeToOrder && current.stock.gt(0)) {
    throw new MaterialError(`${current.name} still has ready stock. Set its stock to 0 in Inventory first.`);
  }
  const learns = await learnsUse(client);
  const category = await findOrCreateCategory(client, input.category);
  const data = {
    // A learned amount is for one dish as it is sold, so there the size of the recipe plays no part.
    name: input.name, price: input.price, categoryId: category.id, recipeYield: learns ? current?.recipeYield ?? 1 : input.makes,
    madeToOrder: true, trackStock: false, stock: 0, costPrice: null,
  };
  const recipe = input.ingredients.map(({ materialId, quantity, share }) => {
    const before = current?.recipe.find((item) => item.materialId === materialId);
    const typed = quantity?.gt(0) ? quantity : null;
    if (!typed && !learns) {
      throw new MaterialError(`Enter how much ${materials.find((material) => material.id === materialId)?.name} goes in.`, 422);
    }
    return { materialId, quantity: typed ?? 0, typedQuantity: typed, share: share ?? before?.share ?? 1 };
  });
  const include = { category: true, aliases: true, ...recipeInclude };
  const saved = current
    ? await client.product.update({ where: { id: current.id }, data: { ...data, recipe: { deleteMany: {}, create: recipe } }, include })
    : await client.product.create({
      data: { ...data, sku: `DISH-${Date.now().toString(36).toUpperCase()}`, image: "🍽️", unit: "PIECE", reorderLevel: 0, recipe: { create: recipe } },
      include,
    });
  if (!learns) return saved;
  for (const { materialId } of recipe) await applyAverage(client, materialId);
  return client.product.findUniqueOrThrow({ where: { id: saved.id }, include });
}

/** Takes the ingredients of the sold dishes out of the stock. */
export async function takeMaterials(
  client: Client,
  orderId: string,
  userId: string,
  sold: { dish: { recipeYield: Prisma.Decimal; recipe: { materialId: number; quantity: Prisma.Decimal; material: { averageCost: Prisma.Decimal } }[] }; quantity: Prisma.Decimal }[],
) {
  const used = new Map<number, { quantity: Prisma.Decimal; unitCost: Prisma.Decimal }>();
  for (const { dish, quantity } of sold) {
    for (const item of dish.recipe) {
      const before = used.get(item.materialId)?.quantity ?? decimal(0);
      used.set(item.materialId, {
        quantity: before.plus(item.quantity.mul(quantity).div(dish.recipeYield)),
        unitCost: item.material.averageCost,
      });
    }
  }
  for (const [materialId, item] of [...used].sort(([a], [b]) => a - b)) {
    const quantity = amount(item.quantity);
    // Not known yet how much goes in; it is worked out once the material is finished.
    if (quantity.isZero()) continue;
    await client.material.update({ where: { id: materialId }, data: { stock: { decrement: quantity } } });
    await client.materialEntry.create({
      data: { materialId, type: "SALE", quantity: quantity.negated(), unitCost: item.unitCost, orderId, userId },
    });
  }
}

/**
 * Puts the ingredients back for an order that never really happened (deleted or undone). Not for a
 * refund: that food is already cooked.
 */
export async function returnMaterials(client: Client, orderId: string, userId: string, note: string) {
  const entries = await client.materialEntry.findMany({ where: { orderId, type: "SALE" }, orderBy: { materialId: "asc" } });
  for (const entry of entries) {
    // Since then the owner said how much is really there, so there is nothing to put back.
    if (await client.materialEntry.findFirst({ where: { materialId: entry.materialId, type: "USED", id: { gt: entry.id } }, select: { id: true } })) continue;
    await client.material.update({ where: { id: entry.materialId }, data: { stock: { decrement: entry.quantity } } });
    await client.materialEntry.create({
      data: { materialId: entry.materialId, type: "RETURN", quantity: entry.quantity.negated(), unitCost: entry.unitCost, orderId, userId, note },
    });
  }
}
