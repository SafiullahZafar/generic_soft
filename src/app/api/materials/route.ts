import { requireRole } from "@/lib/auth";
import { materialInput } from "@/lib/validation";
import { createMaterial } from "@/server/services/material-service";
import { materialErrorResponse } from "./error-response";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory", "Products", "Reports");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const materials = await db.material.findMany({
      where: { isActive: true },
      include: { recipes: { where: { quantity: 0, product: { isActive: true } }, select: { id: true }, take: 1 } },
      orderBy: { name: "asc" },
    });
    return Response.json({ materials: materials.map(({ recipes, ...material }) => ({ ...material, learning: recipes.length > 0 })) });
  } catch (error) {
    return materialErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const { db, session } = authorization;
  try {
    const input = materialInput.parse(await request.json());
    const material = await db.$transaction((transaction) => createMaterial(transaction, input, session.userId), { isolationLevel: "Serializable" });
    return Response.json({ material }, { status: 201 });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
