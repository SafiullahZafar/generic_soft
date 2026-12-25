import { requireRole } from "@/lib/auth";
import { errorResponse, purchaseInput } from "@/lib/validation";
import { createPurchase } from "@/server/services/purchase-service";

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
    const purchase = await prisma.$transaction((transaction) => createPurchase(transaction, input), { isolationLevel: "Serializable" });
    return Response.json({ purchase }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
