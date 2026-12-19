import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, stockAdjustmentInput } from "@/lib/validation";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = stockAdjustmentInput.parse(await request.json());
    const delta = input.direction === "ADD" ? input.quantity : -input.quantity;
    const movement = await prisma.$transaction(async (transaction) => {
      const product = await transaction.product.findFirst({ where: { id: input.productId, isActive: true } });
      if (!product) throw new Error("Product not found.");
      const updated = await transaction.product.updateMany({
        where: { id: product.id, ...(delta < 0 ? { stock: { gte: input.quantity } } : {}) },
        data: { stock: { increment: delta } },
      });
      if (updated.count !== 1) throw new Error(`Not enough stock to remove ${input.quantity} units of ${product.name}.`);
      return transaction.stockMovement.create({
        data: {
          productId: product.id,
          userId: authorization.session.userId,
          type: "ADJUSTMENT",
          quantity: delta,
          reason: input.reason,
          note: input.note,
        },
        include: { product: { select: { id: true, name: true, sku: true } }, user: { select: { name: true } } },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ movement }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (error.message === "Product not found." || error.message.startsWith("Not enough stock"))) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
