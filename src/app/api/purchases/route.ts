import { requireRole } from "@/lib/auth";
import { errorResponse, purchaseInput } from "@/lib/validation";
import { calculateLineTotals } from "@/lib/decimal-math";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases", "Suppliers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { searchParams } = new URL(request.url);
    const supplierId = searchParams.get("supplierId");
    const status = searchParams.get("status");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const purchases = await prisma.purchase.findMany({
      where: {
        ...(supplierId && Number.isInteger(Number(supplierId)) ? { supplierId: Number(supplierId) } : {}),
        ...(status && ["PENDING", "RECEIVED", "CANCELLED"].includes(status) ? { status: status as "PENDING" | "RECEIVED" | "CANCELLED" } : {}),
        ...(from || to ? { date: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
      },
      include: { supplier: true, items: { include: { product: { select: { id: true, name: true, sku: true } } } }, payments: true },
      orderBy: { date: "desc" },
    });
    return Response.json({ purchases });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = purchaseInput.parse(await request.json());
    const purchase = await prisma.$transaction(async (transaction) => {
      const supplier = await transaction.supplier.findFirst({ where: { id: input.supplierId, isActive: true } });
      if (!supplier) throw new Error("Supplier not found.");
      const products = await transaction.product.findMany({ where: { id: { in: input.items.map((item) => item.productId) }, isActive: true, isSystem: false } });
      if (products.length !== input.items.length) throw new Error("One or more products are unavailable.");
      const productMap = new Map(products.map((product) => [product.id, product]));
      if (input.items.some((item) => productMap.get(item.productId)?.unit === "PIECE" && !item.quantity.isInteger())) {
        throw new Error("Piece purchase quantities must be whole numbers.");
      }
      const { total } = calculateLineTotals(input.items.map((item) => ({ unitCost: item.costPrice, quantity: item.quantity })));
      if (input.amountPaid.gt(total)) throw new Error("Initial payment cannot exceed the purchase total.");
      const purchase = await transaction.purchase.create({
        data: {
          invoiceNumber: input.invoiceNumber,
          supplierId: supplier.id,
          date: input.date,
          subtotal: total,
          total,
          amountPaid: input.amountPaid,
          paymentStatus: input.amountPaid.isZero() ? "UNPAID" : input.amountPaid.gte(total) ? "PAID" : "PARTIAL",
          items: {
            create: input.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              costPrice: item.costPrice,
            })),
          },
          ...(input.amountPaid.isPositive() ? {
            payments: {
              create: {
                supplierId: supplier.id,
                amount: input.amountPaid,
                method: input.paymentMethod!,
                note: `Initial payment for invoice ${input.invoiceNumber}`,
              },
            },
          } : {}),
        },
        include: { supplier: true, items: { include: { product: true } }, payments: true },
      });
      await transaction.supplier.update({
        where: { id: supplier.id },
        data: { balanceOwed: { increment: total.minus(input.amountPaid) } },
      });
      return purchase;
    }, { isolationLevel: "Serializable" });
    return Response.json({ purchase }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && ["Supplier not found.", "One or more products are unavailable.", "Piece purchase quantities must be whole numbers.", "Initial payment cannot exceed the purchase total."].includes(error.message)) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
