import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { calculateOrderTotals, quantity } from "@/lib/decimal-math";
import { UserError } from "@/lib/user-error";
import { dishCost, recipeInclude, takeMaterials } from "@/server/services/material-service";
import type { saleInput } from "@/lib/validation";
import type { z } from "zod";

export type SaleInput = z.infer<typeof saleInput>;
export type RecordSource = "pos" | "voice";
export type OrderLineOverride = { unitPrice: Prisma.Decimal; productName?: string };

export async function createOrder(
  transaction: Prisma.TransactionClient,
  input: SaleInput,
  userId: string,
  options: { source?: RecordSource; voiceDraftId?: string; lineOverrides?: Map<number, OrderLineOverride> } = {},
) {
  const source = options.source ?? "pos";
  const products = await transaction.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) }, isActive: true },
    include: recipeInclude,
  });
  if (products.length !== input.items.length) throw new Error("One or more products are unavailable.");

  const productMap = new Map(products.map((product) => [product.id, product]));
  for (const item of input.items) {
    const product = productMap.get(item.productId);
    if (!product) throw new Error("One or more products are unavailable.");
    if (product.isSystem && (source !== "voice" || product.sku !== "SYSTEM-QUICK-SALE")) {
      throw new Error("One or more products are unavailable.");
    }
    if (product.trackStock && product.stock.lt(item.quantity)) throw new Error(`Not enough stock for ${product.name}.`);
    if (product.unit === "PIECE" && !item.quantity.isInteger()) throw new Error(`Quantity for ${product.name} must be a whole number.`);
  }

  const customer = input.customerId
    ? await transaction.customer.findUnique({ where: { id: input.customerId } })
    : null;
  if (input.customerId && !customer) throw new Error("Customer not found.");
  if (customer?.archived) throw new Error("Archived customers cannot be used for a sale.");
  if (input.paymentMethod === "CREDIT" && !customer) throw new Error("Choose a customer for a credit sale.");

  const settings = await transaction.storeSettings.findFirst({ select: { taxRate: true } });
  const totals = calculateOrderTotals(input.items.map((item) => ({
    unitPrice: options.lineOverrides?.get(item.productId)?.unitPrice ?? productMap.get(item.productId)!.price,
    quantity: item.quantity,
  })), input.discount, settings?.taxRate ?? 8);
  const paidAmount = input.paymentMethod === "CREDIT" ? input.paidAmount : totals.total;

  for (const item of input.items) {
    const product = productMap.get(item.productId)!;
    if (!product.trackStock) continue;
    const update = await transaction.product.updateMany({
      where: { id: item.productId, isActive: true, trackStock: true, stock: { gte: item.quantity } },
      data: { stock: { decrement: item.quantity } },
    });
    if (update.count !== 1) throw new Error("Inventory changed during checkout. Please review the cart and try again.");
    await transaction.stockMovement.create({
      data: {
        productId: item.productId,
        userId,
        type: "SALE",
        quantity: quantity(item.quantity).negated(),
        reason: "Sale",
        note: source === "voice" ? "Voice sale" : "POS checkout",
        source,
        voiceDraftId: options.voiceDraftId,
      },
    });
  }

  const order = await transaction.order.create({
    data: {
      orderNumber: `NS-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      userId,
      customerId: customer?.id,
      paymentMethod: input.paymentMethod,
      paidAmount,
      source,
      voiceDraftId: options.voiceDraftId,
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      items: {
        create: input.items.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            productId: product.id,
            productName: options.lineOverrides?.get(item.productId)?.productName ?? product.name,
            quantity: item.quantity,
            unitPrice: options.lineOverrides?.get(item.productId)?.unitPrice ?? product.price,
            costPrice: product.madeToOrder ? dishCost(product) : product.costPrice,
            madeToOrder: product.madeToOrder,
          };
        }),
      },
    },
    include: { items: true, user: { select: { name: true } }, customer: { select: { id: true, name: true } } },
  });

  await takeMaterials(transaction, order.id, userId, input.items.flatMap((item) => {
    const dish = productMap.get(item.productId)!;
    return dish.madeToOrder ? [{ dish, quantity: item.quantity }] : [];
  }));

  if (input.paymentMethod === "CREDIT" && customer) {
    await transaction.ledgerEntry.create({
      data: {
        customerId: customer.id,
        type: "CREDIT_SALE",
        amount: totals.total.minus(paidAmount),
        orderId: order.id,
        source,
        voiceDraftId: options.voiceDraftId,
        createdById: userId,
      },
    });
  }

  return order;
}

/** Gives the money back: ready goods return to stock, a credit sale is taken off the customer's account. */
export async function refundOrder(transaction: Prisma.TransactionClient, id: string, userId: string) {
  const existing = await transaction.order.findUnique({ where: { id }, include: { items: { include: { product: true } } } });
  if (!existing) throw new UserError("Order not found.");
  if (existing.status !== "COMPLETED") throw new UserError("Only completed orders can be refunded.");
  const updated = await transaction.order.updateMany({ where: { id, status: "COMPLETED" }, data: { status: "REFUNDED", refundedAt: new Date() } });
  if (updated.count !== 1) throw new UserError("Order status changed. Refresh and try again.");
  for (const item of existing.items) {
    if (!item.product.trackStock) continue;
    await transaction.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
    await transaction.stockMovement.create({
      data: {
        productId: item.productId,
        userId,
        type: "REFUND",
        quantity: item.quantity,
        reason: "Refund",
        note: `Refund for ${existing.orderNumber}`,
      },
    });
  }
  if (existing.paymentMethod === "CREDIT" && existing.customerId) {
    await transaction.ledgerEntry.create({
      data: {
        customerId: existing.customerId,
        type: "REFUND",
        amount: existing.paidAmount.minus(existing.total),
        orderId: existing.id,
        source: existing.source,
        createdById: userId,
      },
    });
  }
  return transaction.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
}
