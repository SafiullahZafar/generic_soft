import { requireRole } from "@/lib/auth";
import { errorResponse, supplierInput } from "@/lib/validation";
import { deleteSupplier } from "@/server/services/delete-service";

type RouteContext = { params: Promise<{ id: string }> };

function parseId(value: string) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Suppliers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = parseId((await context.params).id);
    if (!id) return Response.json({ error: "Invalid supplier id." }, { status: 400 });
    const input = supplierInput.parse(await request.json());
    const supplier = await prisma.supplier.update({ where: { id, isActive: true }, data: input });
    return Response.json({ supplier });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Suppliers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = parseId((await context.params).id);
    if (!id) return Response.json({ error: "Invalid supplier id." }, { status: 400 });
    await prisma.$transaction((transaction) => deleteSupplier(transaction, id));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
