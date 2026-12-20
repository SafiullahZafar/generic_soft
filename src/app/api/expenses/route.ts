import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, expenseInput } from "@/lib/validation";
import { createDueRecurringExpenses } from "@/lib/recurring-expenses";
import { sumDecimals } from "@/server/services/decimal-math";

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
    const total = sumDecimals(expenses.map((expense) => expense.amount));
    return Response.json({ expenses, total: total.toNumber() });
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
