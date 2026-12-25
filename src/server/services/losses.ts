import type { Prisma, PrismaClient } from "@prisma/client";
import { decimal, money, sumDecimals } from "@/lib/decimal-math";

/** Goods and raw materials that were lost instead of sold, valued at what they cost. */
export async function lossesBetween(db: PrismaClient, from: Date, to: Date) {
  const [movements, entries] = await Promise.all([
    db.stockMovement.findMany({
      where: {
        type: "ADJUSTMENT", reason: { in: ["DAMAGED", "EXPIRED", "LOST"] }, quantity: { lt: 0 }, createdAt: { gte: from, lte: to },
      },
      select: { productId: true, quantity: true, unitCost: true, product: { select: { costPrice: true } } },
    }),
    db.materialEntry.findMany({
      // A count that finds more than expected makes up for one that found less.
      // Used up while no dish of it was sold is a loss as well.
      where: { OR: [{ type: { in: ["WASTE", "COUNT"] } }, { type: "USED", uses: { none: {} } }], date: { gte: from, lte: to } },
      select: { quantity: true, unitCost: true },
    }),
  ]);
  const byProduct = new Map<number, Prisma.Decimal>();
  for (const movement of movements) {
    // Losses from before the cost was saved with them use today's cost.
    const loss = money(movement.quantity.abs().mul(movement.unitCost ?? movement.product.costPrice ?? 0));
    byProduct.set(movement.productId, (byProduct.get(movement.productId) ?? decimal(0)).plus(loss));
  }
  const materials = money(sumDecimals(entries.map((entry) => entry.quantity.negated().mul(entry.unitCost))));
  return { byProduct, total: sumDecimals([...byProduct.values()]).plus(materials) };
}
