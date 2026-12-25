import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const purchase = await prisma.$transaction(async (transaction) => {
      const current = await transaction.purchase.findUnique({ where: { id }, include: { items: true } });
      if (!current) throw new Error("Purchase not found.");
      if (current.status !== "PENDING") throw new Error("Only pending purchases can be received.");
      for (const item of current.items) {
        await transaction.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity }, costPrice: item.costPrice },
        });
        await transaction.stockMovement.create({
          data: {
            productId: item.productId,
            userId: authorization.session.userId,
            type: "PURCHASE_RECEIVED",
            quantity: item.quantity,
            reason: "Purchase received",
            note: `Invoice ${current.invoiceNumber}`,
          },
        });
      }
      return transaction.purchase.update({
        where: { id },
        data: { status: "RECEIVED" },
        include: { supplier: true, items: { include: { product: true } }, payments: true },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ purchase });
  } catch (error) {
    if (error instanceof Error && ["Purchase not found.", "Only pending purchases can be received."].includes(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
