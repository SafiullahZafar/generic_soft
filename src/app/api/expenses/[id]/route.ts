import { requireRole } from "@/lib/auth";
import { errorResponse, expenseInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const input = expenseInput.parse(await request.json());
    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) return Response.json({ error: "Expense not found." }, { status: 404 });
    if (existing.voidedAt) return Response.json({ error: "Voided expenses cannot be edited." }, { status: 409 });
    if (!await prisma.expenseCategory.findUnique({ where: { id: input.categoryId } })) {
      return Response.json({ error: "Expense category not found." }, { status: 400 });
    }
    const expense = await prisma.expense.update({
      where: { id },
      data: {
        date: input.date,
        categoryId: input.categoryId,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        description: input.description,
        receiptUrl: input.receiptUrl,
      },
      include: { category: true },
    });
    return Response.json({ expense });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const expense = await prisma.expense.findUnique({ where: { id } });
    if (!expense) return Response.json({ error: "Expense not found." }, { status: 404 });
    if (expense.voidedAt) return Response.json({ error: "Expense is already voided." }, { status: 409 });
    if (expense.recurringExpenseId) {
      await prisma.$transaction([
        prisma.expense.delete({ where: { id } }),
        prisma.recurringExpense.update({ where: { id: expense.recurringExpenseId }, data: { isActive: false } }),
      ]);
    } else {
      await prisma.expense.delete({ where: { id } });
    }
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
