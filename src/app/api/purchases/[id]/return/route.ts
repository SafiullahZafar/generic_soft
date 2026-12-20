import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";
import { decimal, money, sumDecimals } from "@/server/services/decimal-math";
import { Prisma } from "@prisma/client";
import { quantityInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const returnInput = z.object({
  items: z.array(z.object({
    purchaseItemId: z.coerce.number().int().positive(),
    quantity: quantityInput.refine((value) => value.isPositive(), "Quantity must be positive."),
  })).min(1).max(200),
}).superRefine((input, context) => {
  if (new Set(input.items.map((item) => item.purchaseItemId)).size !== input.items.length) {
    context.addIssue({ code: "custom", path: ["items"], message: "Each purchase item may only appear once." });
  }
});

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const input = returnInput.parse(await request.json());
    const purchase = await prisma.$transaction(async (transaction) => {
      const current = await transaction.purchase.findUnique({ where: { id }, include: { items: { include: { product: { select: { unit: true } } } } } });
      if (!current || current.status !== "RECEIVED") throw new Error("Only received purchases can be returned.");
      const returnValues: Prisma.Decimal[] = [];
      for (const returned of input.items) {
        const item = current.items.find((candidate) => candidate.id === returned.purchaseItemId);
        if (!item || item.returnedQuantity.plus(returned.quantity).gt(item.quantity)) throw new Error("Return quantity exceeds the received amount.");
        if (item.product.unit === "PIECE" && !returned.quantity.isInteger()) throw new Error("Piece return quantities must be whole numbers.");
        const update = await transaction.product.updateMany({
          where: { id: item.productId, stock: { gte: returned.quantity } },
          data: { stock: { decrement: returned.quantity } },
        });
        if (update.count !== 1) throw new Error("Not enough stock is available to return these units.");
        await transaction.purchaseItem.update({
          where: { id: item.id },
          data: { returnedQuantity: { increment: returned.quantity } },
        });
        await transaction.stockMovement.create({
          data: {
            productId: item.productId,
            userId: authorization.session.userId,
            type: "PURCHASE_RETURN",
            quantity: returned.quantity.negated(),
            reason: "Purchase return",
            note: `Return against invoice ${current.invoiceNumber}`,
          },
        });
        returnValues.push(money(decimal(item.costPrice).mul(returned.quantity)));
      }
      const returnValue = sumDecimals(returnValues);
      const remainingTotal = current.total.minus(returnValue);
      if (remainingTotal.lt(current.amountPaid)) throw new Error("Return exceeds the unpaid supplier balance. Reconcile the supplier payment first.");
      await transaction.purchase.update({
        where: { id },
        data: {
          total: remainingTotal,
          subtotal: { decrement: returnValue },
          paymentStatus: remainingTotal.eq(current.amountPaid) ? "PAID" : current.amountPaid.isPositive() ? "PARTIAL" : "UNPAID",
        },
      });
      await transaction.supplier.update({
        where: { id: current.supplierId },
        data: { balanceOwed: { decrement: returnValue } },
      });
      return transaction.purchase.findUniqueOrThrow({
        where: { id },
        include: { supplier: true, items: { include: { product: true } }, payments: true },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ purchase });
  } catch (error) {
    if (error instanceof Error && [
      "Only received purchases can be returned.",
      "Return quantity exceeds the received amount.",
      "Piece return quantities must be whole numbers.",
      "Not enough stock is available to return these units.",
      "Return exceeds the unpaid supplier balance. Reconcile the supplier payment first.",
    ].includes(error.message)) return Response.json({ error: error.message }, { status: 409 });
    return errorResponse(error);
  }
}
