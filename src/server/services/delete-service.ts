import type { Prisma } from "@prisma/client";
import { UserError } from "@/lib/user-error";

type Client = Prisma.TransactionClient;

/** Records with history stay, so that earlier bills and reports keep making sense. */
export async function deleteProduct(client: Client, id: number) {
  const product = await client.product.findUnique({
    where: { id },
    include: { _count: { select: { orderItems: true, purchaseItems: true, stockMovements: true } } },
  });
  if (!product) throw new UserError("Product not found.", 404);
  if (product.isSystem) throw new UserError("System products cannot be deleted.");
  if (product._count.orderItems || product._count.purchaseItems || product._count.stockMovements) {
    throw new UserError("This product has order, purchase, or stock history and cannot be deleted.");
  }
  await client.product.delete({ where: { id } });
}

export async function deleteCategory(client: Client, id: number) {
  const category = await client.category.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
  if (!category) throw new UserError("Category not found.", 404);
  if (category._count.products > 0) throw new UserError("This category is used by products and cannot be deleted.");
  await client.category.delete({ where: { id } });
}

export async function deleteSupplier(client: Client, id: number) {
  const supplier = await client.supplier.findUnique({
    where: { id, isActive: true },
    include: { _count: { select: { purchases: true, payments: true } } },
  });
  if (!supplier) throw new UserError("Supplier not found.", 404);
  if (supplier._count.purchases || supplier._count.payments || !supplier.balanceOwed.isZero()) {
    throw new UserError("This supplier has purchase, payment, or balance history and cannot be deleted.");
  }
  await client.supplier.delete({ where: { id } });
}

export async function deleteExpense(client: Client, id: string) {
  const expense = await client.expense.findUnique({ where: { id } });
  if (!expense) throw new UserError("Expense not found.", 404);
  if (expense.voidedAt) throw new UserError("Expense is already voided.");
  await client.expense.delete({ where: { id } });
  if (expense.recurringExpenseId) {
    await client.recurringExpense.update({ where: { id: expense.recurringExpenseId }, data: { isActive: false } });
  }
}
