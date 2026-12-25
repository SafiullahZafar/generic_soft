import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { cancelPurchase } from "@/server/services/purchase-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const { id } = await context.params;
    await db.$transaction((transaction) => cancelPurchase(transaction, id), { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
