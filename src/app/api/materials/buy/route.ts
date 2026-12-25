import { requireRole } from "@/lib/auth";
import { materialBuyInput } from "@/lib/validation";
import { buyMaterials } from "@/server/services/material-service";
import { materialErrorResponse } from "../error-response";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db, session } = authorization;
  try {
    const input = materialBuyInput.parse(await request.json());
    await db.$transaction((transaction) => buyMaterials(transaction, input, session.userId), { isolationLevel: "Serializable", timeout: 20_000 });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
