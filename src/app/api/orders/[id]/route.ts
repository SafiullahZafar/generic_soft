import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const order = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.order.findUnique({ where: { id }, include: { items: true } });
      if (!existing) throw new Error("Order not found.");
      if (existing.status !== "COMPLETED") throw new Error("Only completed orders can be refunded.");
      const refundedAt = new Date();
      const updated = await transaction.order.updateMany({ where: { id, status: "COMPLETED" }, data: { status: "REFUNDED", refundedAt } });
      if (updated.count !== 1) throw new Error("Order status changed. Refresh and try again.");
      for (const item of existing.items) {
        await transaction.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
        await transaction.stockMovement.create({
          data: {
            productId: item.productId,
            userId: authorization.session.userId,
            type: "REFUND",
            quantity: item.quantity,
            reason: "Refund",
            note: `Refund for ${existing.orderNumber}`,
          },
        });
      }
      return transaction.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
    }, { isolationLevel: "Serializable" });
    return Response.json({ order });
  } catch (error) {
    if (error instanceof Error && (error.message === "Order not found." || error.message.startsWith("Only completed") || error.message.startsWith("Order status changed"))) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    await prisma.$transaction(async (transaction) => {
      const existing = await transaction.order.findUnique({ where: { id }, include: { items: true } });
      if (!existing) throw new Error("Order not found.");
      if (existing.status === "COMPLETED") {
        for (const item of existing.items) {
          await transaction.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
          await transaction.stockMovement.create({
            data: {
              productId: item.productId,
              userId: authorization.session.userId,
              type: "REFUND",
              quantity: item.quantity,
              reason: "Order deleted",
              note: `Deleted order ${existing.orderNumber}`,
            },
          });
        }
      }
      await transaction.order.delete({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === "Order not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    return errorResponse(error);
  }
}
