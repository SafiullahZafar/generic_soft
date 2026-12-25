import type { PrismaClient } from "@prisma/client";

export async function createDueRecurringExpenses(prisma: PrismaClient, now = new Date()) {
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
