import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { returnMaterials } from "@/server/services/material-service";
import { refundOrder } from "@/server/services/order-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Orders");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const order = await prisma.$transaction(
      (transaction) => refundOrder(transaction, id, authorization.session.userId), { isolationLevel: "Serializable" },
    );
    return Response.json({ order });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN"], "Orders");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    await prisma.$transaction(async (transaction) => {
      const existing = await transaction.order.findUnique({
        where: { id },
        include: { items: { include: { product: true } }, ledgerEntries: { select: { id: true } } },
      });
      if (!existing) throw new Error("Order not found.");
      if (existing.ledgerEntries.length) {
        throw new Error("Orders with customer ledger entries cannot be deleted; refund the order instead.");
      }
      if (existing.status === "COMPLETED") {
        for (const item of existing.items) {
          if (!item.product.trackStock) continue;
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
        await returnMaterials(transaction, id, authorization.session.userId, `Deleted order ${existing.orderNumber}`);
      }
      await transaction.order.delete({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === "Order not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message.startsWith("Orders with customer ledger entries")) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
