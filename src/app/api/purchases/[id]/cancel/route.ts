import { requireRole } from "@/lib/auth";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    await prisma.$transaction(async (transaction) => {
      const purchase = await transaction.purchase.findUnique({ where: { id } });
      if (!purchase) throw new Error("Purchase not found.");
      if (purchase.status !== "PENDING") throw new Error("Only pending purchases can be cancelled.");
      if (purchase.amountPaid.isPositive()) throw new Error("Refund or reconcile the supplier payment before cancelling.");
      await transaction.supplier.update({ where: { id: purchase.supplierId }, data: { balanceOwed: { decrement: purchase.total } } });
      await transaction.purchase.update({ where: { id }, data: { status: "CANCELLED" } });
    }, { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (["Purchase not found.", "Only pending purchases can be cancelled.", "Refund or reconcile the supplier payment before cancelling."].includes(message)) {
      return Response.json({ error: message }, { status: 409 });
    }
    console.error(error);
    return Response.json({ error: "An unexpected server error occurred." }, { status: 500 });
  }
}
