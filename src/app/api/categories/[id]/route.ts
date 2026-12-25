import { requireRole } from "@/lib/auth";
import { errorResponse, productCategoryInput } from "@/lib/validation";
import { deleteCategory } from "@/server/services/delete-service";

type RouteContext = { params: Promise<{ id: string }> };

function parseId(value: string) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Categories");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = parseId((await context.params).id);
    if (!id) return Response.json({ error: "Invalid category id." }, { status: 400 });
    const input = productCategoryInput.parse(await request.json());
    const category = await prisma.category.update({ where: { id }, data: input });
    return Response.json({ category });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Categories");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = parseId((await context.params).id);
    if (!id) return Response.json({ error: "Invalid category id." }, { status: 400 });
    await prisma.$transaction((transaction) => deleteCategory(transaction, id));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
