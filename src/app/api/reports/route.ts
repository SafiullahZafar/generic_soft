import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";

const dateRangeInput = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
}).superRefine((range, context) => {
  for (const [key, value] of Object.entries(range)) {
    const dateOnly = value && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const parsedDateOnly = dateOnly ? new Date(`${value}T00:00:00.000Z`) : null;
    const isValidDateOnly = parsedDateOnly && Number.isFinite(parsedDateOnly.getTime()) && parsedDateOnly.toISOString().slice(0, 10) === value;
    if (value && !(dateOnly ? isValidDateOnly : Number.isFinite(Date.parse(value)))) {
      context.addIssue({ code: "custom", path: [key], message: "Use a valid date or ISO timestamp." });
    }
  }
});

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const range = dateRangeInput.parse({
      from: searchParams.get("from") ?? undefined,
      to: searchParams.get("to") ?? undefined,
    });
    const start = range.from
      ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(range.from) ? `${range.from}T00:00:00.000Z` : range.from)
      : new Date(new Date().setHours(0, 0, 0, 0));
    const end = range.to
      ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(range.to) ? `${range.to}T23:59:59.999Z` : range.to)
      : new Date();
    if (start > end) return Response.json({ error: "The report start date must be before its end date." }, { status: 400 });

    const [orders, purchases, expenses, suppliers, products] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: start, lte: end }, status: "COMPLETED" },
        include: { items: { include: { product: { include: { category: true } } } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.purchase.findMany({
        where: { date: { gte: start, lte: end }, status: { not: "CANCELLED" } },
        include: { supplier: true, items: { include: { product: true } } },
        orderBy: { date: "desc" },
      }),
      prisma.expense.findMany({
        where: { date: { gte: start, lte: end } },
        include: { category: true },
        orderBy: { date: "desc" },
      }),
      prisma.supplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      prisma.product.findMany({ where: { isActive: true }, include: { category: true } }),
    ]);

    const productRows = new Map<number, { name: string; category: string; unitsSold: number; revenue: number; costOfGoods: number }>();
    const categoryRows = new Map<string, { category: string; unitsSold: number; revenue: number }>();
    const salesByDay: Record<string, number> = {};
    let revenue = 0;
    let costOfGoods = 0;
    for (const order of orders) {
      const netRevenue = Number(order.subtotal) - Number(order.discount);
      revenue += netRevenue;
      const day = order.createdAt.toISOString().slice(0, 10);
      salesByDay[day] = (salesByDay[day] ?? 0) + netRevenue;
      for (const item of order.items) {
        const itemRevenue = Number(item.unitPrice) * item.quantity;
        const itemCost = Number(item.costPrice ?? item.product.costPrice ?? 0) * item.quantity;
        costOfGoods += itemCost;
        const row = productRows.get(item.productId) ?? {
          name: item.productName, category: item.product.category.name, unitsSold: 0, revenue: 0, costOfGoods: 0,
        };
        row.unitsSold += item.quantity;
        row.revenue += itemRevenue;
        row.costOfGoods += itemCost;
        productRows.set(item.productId, row);
        const categoryRow = categoryRows.get(item.product.category.name) ?? { category: item.product.category.name, unitsSold: 0, revenue: 0 };
        categoryRow.unitsSold += item.quantity;
        categoryRow.revenue += itemRevenue;
        categoryRows.set(item.product.category.name, categoryRow);
      }
    }
    const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
    const purchaseTotal = purchases.reduce((sum, purchase) => sum + Number(purchase.total), 0);
    const stockValue = products.reduce((sum, product) => sum + product.stock * Number(product.costPrice ?? 0), 0);
    const expensesByCategory = new Map<string, number>();
    for (const expense of expenses) {
      expensesByCategory.set(expense.category.name, (expensesByCategory.get(expense.category.name) ?? 0) + Number(expense.amount));
    }

    return Response.json({
      from: start.toISOString(),
      to: end.toISOString(),
      summary: {
        orders: orders.length,
        grossRevenue: revenue,
        estimatedProfit: revenue - costOfGoods,
        purchases: purchaseTotal,
        expenseTotal,
        costOfGoods,
        netProfit: revenue - costOfGoods - expenseTotal,
        stockValue,
      },
      products: Array.from(productRows.values())
        .map((item) => ({ ...item, estimatedProfit: item.revenue - item.costOfGoods }))
        .sort((a, b) => b.revenue - a.revenue),
      categories: Array.from(categoryRows.values()).sort((a, b) => b.revenue - a.revenue),
      salesByDay,
      purchases: purchases.map((purchase) => ({
        invoiceNumber: purchase.invoiceNumber,
        supplier: purchase.supplier.name,
        date: purchase.date,
        status: purchase.status,
        total: Number(purchase.total),
        paymentStatus: purchase.paymentStatus,
      })),
      supplierBalances: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        balanceOwed: Number(supplier.balanceOwed),
      })),
      expenses: expenses.map((expense) => ({
        id: expense.id,
        date: expense.date,
        category: expense.category.name,
        amount: Number(expense.amount),
        description: expense.description,
      })),
      expensesByCategory: Array.from(expensesByCategory, ([category, amount]) => ({ category, amount })),
      stockValuation: products.map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        category: product.category.name,
        quantity: product.stock,
        unitCost: Number(product.costPrice ?? 0),
        value: product.stock * Number(product.costPrice ?? 0),
      })).sort((a, b) => b.value - a.value),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
