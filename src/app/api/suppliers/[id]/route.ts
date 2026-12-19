import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, supplierInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

function parseId(value: string) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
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
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const id = parseId((await context.params).id);
    if (!id) return Response.json({ error: "Invalid supplier id." }, { status: 400 });
    const supplier = await prisma.supplier.update({ where: { id, isActive: true }, data: { isActive: false } });
    return Response.json({ supplier });
  } catch (error) {
    return errorResponse(error);
  }
}
