import type { Prisma } from "@prisma/client";
import type { expenseInput } from "@/lib/validation";
import type { z } from "zod";
import type { RecordSource } from "@/server/services/order-service";

export type ExpenseInput = z.infer<typeof expenseInput>;

export async function createExpense(
  transaction: Prisma.TransactionClient,
  input: ExpenseInput,
  createdById: string,
  options: { source?: RecordSource; voiceDraftId?: string } = {},
) {
  const source = options.source ?? "pos";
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
        createdById,
        source,
        voiceDraftId: options.voiceDraftId,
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
      createdById,
      source,
      voiceDraftId: options.voiceDraftId,
    },
    include: { category: true },
  });
}
