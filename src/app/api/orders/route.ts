import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, saleInput } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import { calculateOrderTotals, quantity } from "@/server/services/decimal-math";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const { searchParams } = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 50));
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const search = searchParams.get("search")?.trim();
  const status = searchParams.get("status");
  const where: Prisma.OrderWhereInput = {};
  if (status === "COMPLETED" || status === "REFUNDED") where.status = status;
  if (search) {
    where.OR = [
      { orderNumber: { contains: search } },
      { items: { some: { productName: { contains: search } } } },
    ];
  }
  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: { items: true, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  return Response.json({ orders, totalCount });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = saleInput.parse(await request.json());
    const order = await prisma.$transaction(async (transaction) => {
      const products = await transaction.product.findMany({
        where: { id: { in: input.items.map((item) => item.productId) }, isActive: true },
      });
      if (products.length !== input.items.length) throw new Error("One or more products are unavailable.");

      const productMap = new Map(products.map((product) => [product.id, product]));
      for (const item of input.items) {
        const product = productMap.get(item.productId);
        if (!product || product.stock.lt(item.quantity)) throw new Error(`Not enough stock for ${product?.name ?? "a selected product"}.`);
        if (product.unit === "PIECE" && !item.quantity.isInteger()) throw new Error(`Quantity for ${product.name} must be a whole number.`);
      }
      const settings = await transaction.storeSettings.findUnique({ where: { id: 1 }, select: { taxRate: true } });
      const finalTotals = calculateOrderTotals(input.items.map((item) => {
        const product = productMap.get(item.productId)!;
        return { unitPrice: product.price, quantity: item.quantity };
      }), input.discount, settings?.taxRate ?? 8);

      for (const item of input.items) {
        const update = await transaction.product.updateMany({
          where: { id: item.productId, isActive: true, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (update.count !== 1) throw new Error("Inventory changed during checkout. Please review the cart and try again.");
        await transaction.stockMovement.create({
          data: {
            productId: item.productId,
            userId: authorization.session.userId,
            type: "SALE",
            quantity: quantity(item.quantity).negated(),
            reason: "Sale",
            note: "POS checkout",
          },
        });
      }

      return transaction.order.create({
        data: {
          orderNumber: `NS-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
          userId: authorization.session.userId,
          paymentMethod: input.paymentMethod,
          subtotal: finalTotals.subtotal,
          discount: finalTotals.discount,
          tax: finalTotals.tax,
          total: finalTotals.total,
          items: {
            create: input.items.map((item) => {
              const product = productMap.get(item.productId)!;
              return { productId: product.id, productName: product.name, quantity: item.quantity, unitPrice: product.price, costPrice: product.costPrice };
            }),
          },
        },
        include: { items: true, user: { select: { name: true } } },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Not enough stock") || error.message.startsWith("Inventory changed") || error.message.startsWith("One or more products") || error.message.startsWith("Discount must") || error.message.startsWith("Quantity for"))) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
