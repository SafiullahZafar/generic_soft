import { requireRole } from "@/lib/auth";
import { materialUpdateInput } from "@/lib/validation";
import { removeMaterial } from "@/server/services/material-service";
import { materialErrorResponse, pathId } from "../error-response";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const id = pathId((await context.params).id);
    const material = await db.material.update({ where: { id, isActive: true }, data: materialUpdateInput.parse(await request.json()) });
    return Response.json({ material });
  } catch (error) {
    return materialErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const id = pathId((await context.params).id);
    await db.$transaction((transaction) => removeMaterial(transaction, id), { isolationLevel: "Serializable" });
    return Response.json({ ok: true });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
