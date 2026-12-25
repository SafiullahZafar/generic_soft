import { requireRole } from "@/lib/auth";
import { errorResponse, supplierInput } from "@/lib/validation";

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
    const supplier = await prisma.supplier.findUnique({
      where: { id, isActive: true },
      include: { _count: { select: { purchases: true, payments: true } } },
    });
    if (!supplier) return Response.json({ error: "Supplier not found." }, { status: 404 });
    if (supplier._count.purchases || supplier._count.payments || !supplier.balanceOwed.isZero()) {
      return Response.json({ error: "This supplier has purchase, payment, or balance history and cannot be deleted." }, { status: 409 });
    }
    await prisma.supplier.delete({ where: { id } });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
