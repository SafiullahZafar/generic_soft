import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { receivePurchase } from "@/server/services/purchase-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Purchases");
  if (authorization.error) return authorization.error;
  const { db, session } = authorization;
  try {
    const { id } = await context.params;
    const { purchase } = await db.$transaction((transaction) => receivePurchase(transaction, id, session.userId), { isolationLevel: "Serializable" });
    return Response.json({ purchase });
  } catch (error) {
    return errorResponse(error);
  }
}
