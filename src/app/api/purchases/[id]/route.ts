import { requireRole } from "@/lib/auth";
import { errorResponse, purchaseInput } from "@/lib/validation";
import { calculateLineTotals } from "@/lib/decimal-math";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const input = purchaseInput.parse(await request.json());
    const purchase = await prisma.$transaction(async (transaction) => {
      const current = await transaction.purchase.findUnique({ where: { id }, include: { items: true } });
      if (!current) throw new Error("Purchase not found.");
      if (current.status !== "PENDING" || current.amountPaid.isPositive()) throw new Error("Only unpaid pending purchases can be edited.");
      const supplier = await transaction.supplier.findFirst({ where: { id: input.supplierId, isActive: true } });
      if (!supplier) throw new Error("Supplier not found.");
      const products = await transaction.product.findMany({ where: { id: { in: input.items.map((item) => item.productId) }, isActive: true, isSystem: false, trackStock: true } });
      if (products.length !== input.items.length) throw new Error("One or more products are unavailable.");
      const productMap = new Map(products.map((product) => [product.id, product]));
      if (input.items.some((item) => productMap.get(item.productId)?.unit === "PIECE" && !item.quantity.isInteger())) {
        throw new Error("Piece purchase quantities must be whole numbers.");
      }
      const { total } = calculateLineTotals(input.items.map((item) => ({ unitCost: item.costPrice, quantity: item.quantity })));
      if (!input.amountPaid.isZero()) throw new Error("Payments must be recorded after saving the purchase.");
      await transaction.supplier.update({ where: { id: current.supplierId }, data: { balanceOwed: { decrement: current.total } } });
      await transaction.supplier.update({ where: { id: supplier.id }, data: { balanceOwed: { increment: total } } });
      await transaction.purchaseItem.deleteMany({ where: { purchaseId: id } });
      return transaction.purchase.update({
        where: { id },
        data: {
          invoiceNumber: input.invoiceNumber,
          supplierId: supplier.id,
          date: input.date,
          subtotal: total,
          total,
          items: { create: input.items.map((item) => ({ productId: item.productId, quantity: item.quantity, costPrice: item.costPrice })) },
        },
        include: { supplier: true, items: { include: { product: true } }, payments: true },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ purchase });
  } catch (error) {
    if (error instanceof Error && ["Purchase not found.", "Only unpaid pending purchases can be edited.", "Supplier not found.", "One or more products are unavailable.", "Piece purchase quantities must be whole numbers.", "Payments must be recorded after saving the purchase."].includes(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    await prisma.$transaction(async (transaction) => {
      const purchase = await transaction.purchase.findUnique({ where: { id } });
      if (!purchase) throw new Error("Purchase not found.");
      if (purchase.status === "RECEIVED") throw new Error("Received purchases cannot be deleted. Return the stock instead.");
      if (purchase.amountPaid.isPositive()) throw new Error("Purchases with payments cannot be deleted.");
      if (purchase.status === "PENDING") {
        await transaction.supplier.update({ where: { id: purchase.supplierId }, data: { balanceOwed: { decrement: purchase.total } } });
      }
      await transaction.purchase.delete({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && ["Purchase not found.", "Received purchases cannot be deleted. Return the stock instead.", "Purchases with payments cannot be deleted."].includes(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
