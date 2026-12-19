import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, saleInput } from "@/lib/validation";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const { searchParams } = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 50));
  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      include: { items: true, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.order.count(),
  ]);
  return Response.json({ orders, totalCount });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "CASHIER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = saleInput.parse(await request.json());
    const order = await prisma.$transaction(async (transaction) => {
      const products = await transaction.product.findMany({
        where: { id: { in: input.items.map((item) => item.productId) }, isActive: true },
      });
      if (products.length !== input.items.length) throw new Error("One or more products are unavailable.");

      const productMap = new Map(products.map((product) => [product.id, product]));
      let subtotal = 0;
      for (const item of input.items) {
        const product = productMap.get(item.productId);
        if (!product || product.stock < item.quantity) throw new Error(`Not enough stock for ${product?.name ?? "a selected product"}.`);
        subtotal += Number(product.price) * item.quantity;
      }
      if (input.discount > subtotal) throw new Error("Discount cannot exceed the sale subtotal.");
      const taxableAmount = subtotal - input.discount;
      const settings = await transaction.storeSettings.findUnique({ where: { id: 1 }, select: { taxRate: true } });
      const taxRate = Number(settings?.taxRate ?? 8) / 100;
      const tax = Math.round(taxableAmount * taxRate * 100) / 100;
      const total = taxableAmount + tax;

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
            quantity: -item.quantity,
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
          subtotal,
          discount: input.discount,
          tax,
          total,
          items: {
            create: input.items.map((item) => {
              const product = productMap.get(item.productId)!;
              return { productId: product.id, productName: product.name, quantity: item.quantity, unitPrice: product.price, costPrice: product.costPrice };
            }),
          },
        },
        include: { items: true },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Not enough stock") || error.message.startsWith("Inventory changed") || error.message.startsWith("One or more products") || error.message.startsWith("Discount cannot"))) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
