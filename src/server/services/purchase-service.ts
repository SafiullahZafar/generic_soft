import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { calculateLineTotals, decimal, money } from "@/lib/decimal-math";
import { UserError } from "@/lib/user-error";
import type { purchaseInput, supplierPaymentInput } from "@/lib/validation";
import { blendedCost } from "@/server/services/material-service";

type Client = Prisma.TransactionClient;

/** Writes down an order from a supplier. The goods count as stock once they are received. */
export async function createPurchase(client: Client, input: z.infer<typeof purchaseInput>) {
  const supplier = await client.supplier.findFirst({ where: { id: input.supplierId, isActive: true } });
  if (!supplier) throw new UserError("Supplier not found.");
  const products = await client.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) }, isActive: true, isSystem: false, trackStock: true },
  });
  if (products.length !== input.items.length) throw new UserError("One or more products are unavailable.");
  const units = new Map(products.map((product) => [product.id, product.unit]));
  if (input.items.some((item) => units.get(item.productId) === "PIECE" && !item.quantity.isInteger())) {
    throw new UserError("Piece purchase quantities must be whole numbers.");
  }
  const { total } = calculateLineTotals(input.items.map((item) => ({ unitCost: item.costPrice, quantity: item.quantity })));
  if (input.amountPaid.gt(total)) throw new UserError("Initial payment cannot exceed the purchase total.");
  const purchase = await client.purchase.create({
    data: {
      invoiceNumber: input.invoiceNumber,
      supplierId: supplier.id,
      date: input.date,
      subtotal: total,
      total,
      amountPaid: input.amountPaid,
      paymentStatus: input.amountPaid.isZero() ? "UNPAID" : input.amountPaid.gte(total) ? "PAID" : "PARTIAL",
      items: { create: input.items.map(({ productId, quantity, costPrice }) => ({ productId, quantity, costPrice })) },
      ...(input.amountPaid.gt(0) ? {
        payments: {
          create: {
            supplierId: supplier.id,
            amount: input.amountPaid,
            method: input.paymentMethod!,
            note: `Initial payment for invoice ${input.invoiceNumber}`,
          },
        },
      } : {}),
    },
    include: { supplier: true, items: { include: { product: true } }, payments: true },
  });
  await client.supplier.update({ where: { id: supplier.id }, data: { balanceOwed: { increment: total.minus(input.amountPaid) } } });
  return purchase;
}

export type CostChange = { productId: number; before: string | null; after: string };

/** Puts the goods of a purchase into stock and works out what one unit costs now. */
export async function receivePurchase(client: Client, id: string, userId: string) {
  const current = await client.purchase.findUnique({ where: { id }, include: { items: true } });
  if (!current) throw new UserError("Purchase not found.");
  if (current.status !== "PENDING") throw new UserError("Only pending purchases can be received.");
  const costs: CostChange[] = [];
  for (const item of current.items) {
    const product = await client.product.findUniqueOrThrow({ where: { id: item.productId } });
    // Goods still on the shelf keep their old price, so the cost is the average of both.
    const costPrice = money(blendedCost(
      product.stock, product.costPrice ?? item.costPrice, item.quantity, item.costPrice.mul(item.quantity),
    ));
    await client.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity }, costPrice } });
    await client.stockMovement.create({
      data: {
        productId: item.productId,
        userId,
        type: "PURCHASE_RECEIVED",
        quantity: item.quantity,
        reason: "Purchase received",
        note: `Invoice ${current.invoiceNumber}`,
      },
    });
    costs.push({ productId: item.productId, before: product.costPrice?.toFixed(2) ?? null, after: costPrice.toFixed(2) });
  }
  const purchase = await client.purchase.update({
    where: { id },
    data: { status: "RECEIVED" },
    include: { supplier: true, items: { include: { product: true } }, payments: true },
  });
  return { purchase, costs };
}

/** Takes received goods out again, as long as they are still in stock. */
export async function unreceivePurchase(client: Client, id: string, userId: string, costs: CostChange[]) {
  const purchase = await client.purchase.findUnique({ where: { id }, include: { items: true } });
  if (purchase?.status !== "RECEIVED" || purchase.items.some((item) => !item.returnedQuantity.isZero())) {
    throw new UserError("This purchase has changed and can no longer be undone.");
  }
  for (const item of purchase.items) {
    const updated = await client.product.updateMany({
      where: { id: item.productId, stock: { gte: item.quantity } },
      data: { stock: { decrement: item.quantity } },
    });
    if (updated.count !== 1) throw new UserError("Some of these goods are already sold, so it cannot be undone.");
    await client.stockMovement.create({
      data: {
        productId: item.productId,
        userId,
        type: "ADJUSTMENT",
        quantity: item.quantity.negated(),
        reason: "Purchase undone",
        note: `Invoice ${purchase.invoiceNumber}`,
      },
    });
  }
  for (const cost of [...costs].reverse()) {
    // A cost that was changed again since then is left alone.
    await client.product.updateMany({ where: { id: cost.productId, costPrice: cost.after }, data: { costPrice: cost.before } });
  }
  return client.purchase.update({ where: { id }, data: { status: "PENDING" } });
}

export async function cancelPurchase(client: Client, id: string) {
  const purchase = await client.purchase.findUnique({ where: { id } });
  if (!purchase) throw new UserError("Purchase not found.");
  if (purchase.status !== "PENDING") throw new UserError("Only pending purchases can be cancelled.");
  if (purchase.amountPaid.gt(0)) throw new UserError("Refund or reconcile the supplier payment before cancelling.");
  await client.supplier.update({ where: { id: purchase.supplierId }, data: { balanceOwed: { decrement: purchase.total } } });
  await client.purchase.update({ where: { id }, data: { status: "CANCELLED" } });
}

export async function paySupplier(client: Client, supplierId: number, input: z.infer<typeof supplierPaymentInput>) {
  const supplier = await client.supplier.findFirst({ where: { id: supplierId, isActive: true } });
  if (!supplier) throw new UserError("Supplier not found.");
  if (input.amount.lte(0)) throw new UserError("Amount must be greater than zero.", 422);
  const purchase = input.purchaseId
    ? await client.purchase.findFirst({ where: { id: input.purchaseId, supplierId, status: { not: "CANCELLED" } } })
    : null;
  if (input.purchaseId && !purchase) throw new UserError("Purchase not found for this supplier.");
  if (purchase && input.amount.gt(purchase.total.minus(purchase.amountPaid))) {
    throw new UserError("Payment exceeds the remaining purchase balance.");
  }
  if (!purchase && input.amount.gt(supplier.balanceOwed)) throw new UserError("Payment exceeds the supplier balance.");

  const payment = await client.supplierPayment.create({
    data: {
      supplierId,
      purchaseId: purchase?.id,
      amount: input.amount,
      method: input.method,
      note: input.note,
      paidAt: input.paidAt,
    },
  });
  if (purchase) {
    const amountPaid = decimal(purchase.amountPaid).plus(input.amount);
    await client.purchase.update({
      where: { id: purchase.id },
      data: { amountPaid, paymentStatus: amountPaid.gte(purchase.total) ? "PAID" : "PARTIAL" },
    });
  }
  await client.supplier.update({ where: { id: supplierId }, data: { balanceOwed: { decrement: input.amount } } });
  return payment;
}
