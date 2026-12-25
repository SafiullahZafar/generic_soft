import { requireRole } from "@/lib/auth";
import { errorResponse, expenseCategoryInput } from "@/lib/validation";
import { aliasRows } from "@/server/services/aliases";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses", "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Invalid category id." }, { status: 400 });
    const input = expenseCategoryInput.parse(await request.json());
    const category = await prisma.expenseCategory.update({
      where: { id },
      data: {
        name: input.name,
        aliases: { deleteMany: {}, create: aliasRows(input.aliases) },
      },
      include: { aliases: true },
    });
    return Response.json({ category });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses", "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Invalid category id." }, { status: 400 });
    const category = await prisma.expenseCategory.findUnique({
      where: { id },
      include: { _count: { select: { expenses: true, recurringExpenses: true } } },
    });
    if (!category) return Response.json({ error: "Category not found." }, { status: 404 });
    if (category._count.expenses || category._count.recurringExpenses) {
      return Response.json({ error: "Categories used by expenses or recurring rules cannot be deleted." }, { status: 409 });
    }
    await prisma.expenseCategory.delete({ where: { id } });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
