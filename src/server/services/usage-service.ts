import { Prisma, type PrismaClient } from "@prisma/client";
import { decimal, sumDecimals } from "@/lib/decimal-math";
import { UserError } from "@/lib/user-error";

type Client = Prisma.TransactionClient;

/** How far back the average looks, and how many finished periods it always uses however old they are. */
const AVERAGE_DAYS = 90;
const AVERAGE_PERIODS = 3;

/** Whether this shop works out by itself how much goes into each dish. */
export async function learnsUse(client: Client | PrismaClient) {
  const settings = await client.storeSettings.findFirst({ select: { businessType: true, recipeMode: true } });
  return settings?.businessType === "KITCHEN" && settings.recipeMode === "AVERAGE";
}

/**
 * Sets what one dish takes of a material to the average of what was really used: all that was used in the
 * finished periods, divided by the dishes sold in them. A dish with share 2 counts as two normal ones.
 */
export async function applyAverage(client: Client, materialId: number) {
  const items = await client.recipeItem.findMany({
    where: { materialId, product: { isActive: true } },
    include: { product: { select: { recipeYield: true } } },
  });
  if (!items.length) return;
  const shares = new Map(items.map((item) => [item.productId, item.share]));
  const since = new Date(Date.now() - AVERAGE_DAYS * 24 * 3_600_000);
  const periods = (await client.materialEntry.findMany({
    where: { materialId, type: "USED", uses: { some: {} } }, orderBy: { id: "desc" }, take: 400, include: { uses: true },
  })).filter((period, index) => index < AVERAGE_PERIODS || period.createdAt > since);
  const used = sumDecimals(periods.map((period) => period.periodUsed ?? 0));
  const portions = sumDecimals(periods.flatMap((period) =>
    period.uses.map((use) => use.sold.mul(shares.get(use.productId) ?? use.share))));
  for (const item of items) {
    const quantity = portions.gt(0)
      ? used.mul(item.share).mul(item.product.recipeYield).div(portions).toDecimalPlaces(8)
      : item.typedQuantity ?? decimal(0);
    if (!quantity.eq(item.quantity)) await client.recipeItem.update({ where: { id: item.id }, data: { quantity } });
  }
}

/** Moves every recipe to the learned amounts, or back to the typed ones. What was never typed keeps its average. */
export async function switchRecipeMode(client: Client, mode: "EXACT" | "AVERAGE") {
  const materials = await client.material.findMany({ where: { isActive: true }, select: { id: true } });
  for (const { id } of materials) {
    if (mode === "AVERAGE") {
      await applyAverage(client, id);
      continue;
    }
    const items = await client.recipeItem.findMany({ where: { materialId: id, typedQuantity: { not: null } } });
    for (const item of items) {
      await client.recipeItem.update({ where: { id: item.id }, data: { quantity: item.typedQuantity! } });
    }
  }
}

/**
 * Ends a period: the owner says a material is finished, or how much is left. What is gone since the last
 * time was used by the dishes sold in between, which is what the average is made of. Returns null when
 * nothing was used.
 */
export async function finishMaterial(
  client: Client,
  material: { id: number; stock: Prisma.Decimal; averageCost: Prisma.Decimal },
  left: Prisma.Decimal,
  userId: string,
  note?: string,
) {
  const materialId = material.id;
  const last = await client.materialEntry.findFirst({
    where: { materialId, type: { in: ["COUNT", "USED"] } }, orderBy: { id: "desc" }, select: { id: true, createdAt: true },
  });
  const start = last ?? await client.materialEntry.findFirst({ where: { materialId }, orderBy: { id: "asc" }, select: { id: true, createdAt: true } });
  if (!start) return null;
  const alreadyTaken = (await client.materialEntry.aggregate({
    where: { materialId, type: { in: ["SALE", "RETURN"] }, ...(last ? { id: { gt: last.id } } : {}) }, _sum: { quantity: true },
  }))._sum.quantity ?? decimal(0);
  const change = left.minus(material.stock);
  const used = change.plus(alreadyTaken).negated();
  if (used.lte(0)) return null;

  const dishes = await client.recipeItem.findMany({
    where: { materialId, share: { gt: 0 }, product: { isActive: true } }, select: { productId: true, share: true },
  });
  const sold = await client.orderItem.groupBy({
    by: ["productId"],
    where: {
      productId: { in: dishes.map((dish) => dish.productId) }, madeToOrder: true,
      // Refunded dishes were cooked as well.
      order: { status: { not: "VOIDED" }, createdAt: { gt: start.createdAt } },
    },
    _sum: { quantity: true },
  });
  const uses = sold.flatMap(({ productId, _sum }) => _sum.quantity?.gt(0)
    ? [{ productId, sold: _sum.quantity, share: dishes.find((dish) => dish.productId === productId)!.share }] : []);
  const entry = await client.materialEntry.create({
    data: {
      materialId, type: "USED", quantity: change, unitCost: material.averageCost, note, userId,
      periodStart: start.createdAt, periodUsed: used, uses: { create: uses },
    },
  });
  await client.material.update({ where: { id: materialId }, data: { stock: { increment: change } } });
  await applyAverage(client, materialId);
  return { entryId: entry.id, used, sold: sumDecimals(uses.map((use) => use.sold)) };
}

/** Refuses a change to something that a finished period was already worked out from. */
export async function checkPeriodOpen(client: Client, entry: { id: number; materialId: number; type: string }) {
  const later = await client.materialEntry.findFirst({
    where: { materialId: entry.materialId, id: { gt: entry.id }, type: { in: entry.type === "USED" ? ["USED", "COUNT"] : ["USED"] } },
    select: { id: true },
  });
  if (later) throw new UserError("This was already counted when the raw material finished. Remove the newer “finished” entry first.");
}

/**
 * What the dishes sold really cost beyond what was written down at the sale. It is only known once a material
 * is finished, and then belongs to every dish sold in that period instead of to the day it finished.
 */
export async function costCorrections(db: PrismaClient, from: Date, to: Date) {
  const periods = (await db.materialEntry.findMany({
    where: { type: "USED", quantity: { not: 0 }, createdAt: { gte: from }, periodStart: { lte: to }, uses: { some: {} } },
    include: { uses: true },
  })).map((entry) => {
    const portions = sumDecimals(entry.uses.map((use) => use.sold.mul(use.share)));
    const perPortion = entry.quantity.negated().mul(entry.unitCost).div(portions);
    return { from: entry.periodStart!, to: entry.createdAt, perDish: new Map(entry.uses.map((use) => [use.productId, perPortion.mul(use.share)])) };
  });
  return (productId: number, soldAt: Date) => sumDecimals(periods
    .filter((period) => soldAt > period.from && soldAt <= period.to)
    .map((period) => period.perDish.get(productId) ?? 0));
}
