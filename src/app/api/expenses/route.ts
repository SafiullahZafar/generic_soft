import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, expenseInput } from "@/lib/validation";

async function createDueRecurringExpenses() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  await prisma.$transaction(async (transaction) => {
    const recurring = await transaction.recurringExpense.findMany({ where: { isActive: true } });
    for (const rule of recurring) {
      const last = rule.lastGeneratedAt;
      if (last && last.getFullYear() === year && last.getMonth() === month) continue;
      const day = Math.min(rule.dayOfMonth, new Date(year, month + 1, 0).getDate());
      const expenseDate = new Date(year, month, day, 9);
      if (expenseDate > now) continue;
      await transaction.expense.create({
        data: {
          date: expenseDate,
          categoryId: rule.categoryId,
          amount: rule.amount,
          paymentMethod: rule.paymentMethod,
          description: rule.description,
          recurringExpenseId: rule.id,
        },
      });
      await transaction.recurringExpense.update({ where: { id: rule.id }, data: { lastGeneratedAt: expenseDate } });
    }
  }, { isolationLevel: "Serializable" });
}

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    await createDueRecurringExpenses();
    const { searchParams } = new URL(request.url);
    const categoryId = Number(searchParams.get("categoryId"));
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const expenses = await prisma.expense.findMany({
      where: {
        ...(Number.isInteger(categoryId) && categoryId > 0 ? { categoryId } : {}),
        ...(from || to ? { date: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
      },
      include: { category: true, recurringExpense: { select: { id: true, isActive: true } } },
      orderBy: { date: "desc" },
    });
    const total = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
    return Response.json({ expenses, total });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = expenseInput.parse(await request.json());
    const expense = await prisma.$transaction(async (transaction) => {
      const category = await transaction.expenseCategory.findUnique({ where: { id: input.categoryId } });
      if (!category) throw new Error("Expense category not found.");
      if (!input.recurring) {
        return transaction.expense.create({
          data: {
            date: input.date,
            categoryId: input.categoryId,
            amount: input.amount,
            paymentMethod: input.paymentMethod,
            description: input.description,
            receiptUrl: input.receiptUrl,
            createdById: authorization.session.userId,
          },
          include: { category: true },
        });
      }
      const rule = await transaction.recurringExpense.create({
        data: {
          categoryId: input.categoryId,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          description: input.description,
          dayOfMonth: input.dayOfMonth!,
          lastGeneratedAt: input.date,
        },
      });
      return transaction.expense.create({
        data: {
          date: input.date,
          categoryId: input.categoryId,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          description: input.description,
          receiptUrl: input.receiptUrl,
          recurringExpenseId: rule.id,
          createdById: authorization.session.userId,
        },
        include: { category: true },
      });
    }, { isolationLevel: "Serializable" });
    return Response.json({ expense }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "Expense category not found.") {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return errorResponse(error);
  }
}
