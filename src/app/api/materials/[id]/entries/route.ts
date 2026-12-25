import { requireRole } from "@/lib/auth";
import { materialEntryInput } from "@/lib/validation";
import { adjustMaterial } from "@/server/services/material-service";
import { materialErrorResponse, pathId } from "../../error-response";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const materialId = pathId((await context.params).id);
    const select = { id: true, type: true, quantity: true, unitCost: true, total: true, note: true, date: true } as const;
    const orderBy = [{ date: "desc" as const }, { id: "desc" as const }];
    const [buys, changes] = await Promise.all([
      db.materialEntry.findMany({ where: { materialId, type: "BUY" }, orderBy, take: 200, select }),
      db.materialEntry.findMany({ where: { materialId, type: { in: ["WASTE", "COUNT"] } }, orderBy, take: 100, select }),
    ]);
    return Response.json({ buys, changes });
  } catch (error) {
    return materialErrorResponse(error);
  }
}

export async function POST(request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db, session } = authorization;
  try {
    const id = pathId((await context.params).id);
    const input = materialEntryInput.parse(await request.json());
    await db.$transaction((transaction) => adjustMaterial(transaction, id, input, session.userId), { isolationLevel: "Serializable" });
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
