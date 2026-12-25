import { requireRole } from "@/lib/auth";
import { errorResponse, expenseInput } from "@/lib/validation";
import { createDueRecurringExpenses } from "@/lib/recurring-expenses";
import { sumDecimals } from "@/lib/decimal-math";
import { createExpense } from "@/server/services/expense-service";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    await createDueRecurringExpenses(prisma);
    const { searchParams } = new URL(request.url);
    const categoryId = Number(searchParams.get("categoryId"));
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const expenses = await prisma.expense.findMany({
      where: {
        voidedAt: null,
        ...(Number.isInteger(categoryId) && categoryId > 0 ? { categoryId } : {}),
        ...(from || to ? { date: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
      },
      include: { category: true, recurringExpense: { select: { id: true, isActive: true } } },
      orderBy: { date: "desc" },
    });
    const total = sumDecimals(expenses.map((expense) => expense.amount));
    return Response.json({ expenses, total: total.toNumber() });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = expenseInput.parse(await request.json());
    const expense = await prisma.$transaction(
      (transaction) => createExpense(transaction, input, authorization.session.userId),
      { isolationLevel: "Serializable" },
    );
    return Response.json({ expense }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "Expense category not found.") {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return errorResponse(error);
  }
}
