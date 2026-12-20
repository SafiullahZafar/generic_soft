import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, supplierPaymentInput } from "@/lib/validation";
import { decimal } from "@/server/services/decimal-math";
import type { Prisma } from "@prisma/client";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const supplierId = Number((await context.params).id);
    if (!Number.isInteger(supplierId) || supplierId <= 0) return Response.json({ error: "Invalid supplier id." }, { status: 400 });
    const input = supplierPaymentInput.parse(await request.json());
    const payment = await prisma.$transaction(async (transaction) => {
      const supplier = await transaction.supplier.findFirst({ where: { id: supplierId, isActive: true } });
      if (!supplier) throw new Error("Supplier not found.");
      let purchase: { id: string; total: Prisma.Decimal; amountPaid: Prisma.Decimal } | null = null;
      if (input.purchaseId) {
        purchase = await transaction.purchase.findFirst({ where: { id: input.purchaseId, supplierId, status: { not: "CANCELLED" } } });
        if (!purchase) throw new Error("Purchase not found for this supplier.");
        if (input.amount.gt(purchase.total.minus(purchase.amountPaid))) throw new Error("Payment exceeds the remaining purchase balance.");
      } else if (input.amount.gt(supplier.balanceOwed)) {
        throw new Error("Payment exceeds the supplier balance.");
      }

      const created = await transaction.supplierPayment.create({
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
        const total = decimal(purchase.total);
        await transaction.purchase.update({
          where: { id: purchase.id },
          data: { amountPaid, paymentStatus: amountPaid.gte(total) ? "PAID" : "PARTIAL" },
        });
      }
      await transaction.supplier.update({
        where: { id: supplierId },
        data: { balanceOwed: { decrement: input.amount } },
      });
      return created;
    }, { isolationLevel: "Serializable" });
    return Response.json({ payment }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && ["Supplier not found.", "Purchase not found for this supplier.", "Payment exceeds the remaining purchase balance.", "Payment exceeds the supplier balance."].includes(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
