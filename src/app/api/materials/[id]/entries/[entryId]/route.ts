import { requireRole } from "@/lib/auth";
import { removeMaterialEntry } from "@/server/services/material-service";
import { materialErrorResponse, pathId } from "../../../error-response";

type Context = { params: Promise<{ id: string; entryId: string }> };

export async function DELETE(_request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const { id, entryId } = await context.params;
    await db.$transaction((transaction) => removeMaterialEntry(transaction, pathId(id), pathId(entryId)), { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
