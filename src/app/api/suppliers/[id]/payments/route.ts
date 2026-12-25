import { requireRole } from "@/lib/auth";
import { errorResponse, supplierPaymentInput } from "@/lib/validation";
import { paySupplier } from "@/server/services/purchase-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Suppliers");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const supplierId = Number((await context.params).id);
    if (!Number.isInteger(supplierId) || supplierId <= 0) return Response.json({ error: "Invalid supplier id." }, { status: 400 });
    const input = supplierPaymentInput.parse(await request.json());
    const payment = await db.$transaction((transaction) => paySupplier(transaction, supplierId, input), { isolationLevel: "Serializable" });
    return Response.json({ payment }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
