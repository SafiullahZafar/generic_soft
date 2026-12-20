import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

const dateRangeInput = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  timeZone: z.string().min(1).default("UTC"),
});

type ReportOrder = Prisma.OrderGetPayload<{
  include: { items: { include: { product: { include: { category: true } } } } };
}>;

function dateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const range = dateRangeInput.parse({
      from: searchParams.get("from"),
      to: searchParams.get("to"),
      timeZone: searchParams.get("timeZone") ?? "UTC",
    });
    const start = new Date(range.from);
    const end = new Date(range.to);
    if (start > end) return Response.json({ error: "The report start date must be before its end date." }, { status: 400 });
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: range.timeZone });
    } catch {
      return Response.json({ error: "Provide a valid time zone." }, { status: 400 });
    }

    const [orders, refunds, purchases, expenses, suppliers, products] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: start, lte: end } },
        include: { items: { include: { product: { include: { category: true } } } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.order.findMany({
        where: { refundedAt: { gte: start, lte: end } },
        include: { items: { include: { product: { include: { category: true } } } } },
        orderBy: { refundedAt: "asc" },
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
    const applyOrder = (order: ReportOrder, direction: 1 | -1, day: Date) => {
      const total = Number(order.total);
      revenue += direction * total;
      const key = dateKey(day, range.timeZone);
      salesByDay[key] = (salesByDay[key] ?? 0) + direction * total;
      const itemsSubtotal = order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
      for (const item of order.items) {
        const itemRevenue = itemsSubtotal > 0 ? total * Number(item.unitPrice) * item.quantity / itemsSubtotal : 0;
        const itemCost = Number(item.costPrice ?? 0) * item.quantity;
        costOfGoods += direction * itemCost;
        const category = item.product.category.name;
        const row = productRows.get(item.productId) ?? {
          name: item.productName, category, unitsSold: 0, revenue: 0, costOfGoods: 0,
        };
        row.unitsSold += direction * item.quantity;
        row.revenue += direction * itemRevenue;
        row.costOfGoods += direction * itemCost;
        productRows.set(item.productId, row);
        const categoryRow = categoryRows.get(category) ?? { category, unitsSold: 0, revenue: 0 };
        categoryRow.unitsSold += direction * item.quantity;
        categoryRow.revenue += direction * itemRevenue;
        categoryRows.set(category, categoryRow);
      }
    };
    for (const order of orders) applyOrder(order, 1, order.createdAt);
    for (const order of refunds) applyOrder(order, -1, order.refundedAt ?? order.createdAt);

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
        .filter((item) => item.unitsSold !== 0 || item.revenue !== 0)
        .map((item) => ({ ...item, estimatedProfit: item.revenue - item.costOfGoods }))
        .sort((a, b) => b.revenue - a.revenue),
      categories: Array.from(categoryRows.values())
        .filter((item) => item.unitsSold !== 0 || item.revenue !== 0)
        .sort((a, b) => b.revenue - a.revenue),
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
