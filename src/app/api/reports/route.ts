import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { allocateMoney, decimal, money, sumDecimals } from "@/server/services/decimal-math";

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

    const productRows = new Map<number, { name: string; category: string; unitsSold: Prisma.Decimal; revenue: Prisma.Decimal; costOfGoods: Prisma.Decimal }>();
    const categoryRows = new Map<string, { category: string; unitsSold: Prisma.Decimal; revenue: Prisma.Decimal }>();
    const salesByDay: Record<string, Prisma.Decimal> = {};
    let revenue = new Prisma.Decimal(0);
    let costOfGoods = new Prisma.Decimal(0);
    const applyOrder = (order: ReportOrder, direction: 1 | -1, day: Date) => {
      const total = decimal(order.total);
      revenue = revenue.plus(total.mul(direction));
      const key = dateKey(day, range.timeZone);
      salesByDay[key] = (salesByDay[key] ?? new Prisma.Decimal(0)).plus(total.mul(direction));
      const weights = order.items.map((item) => money(decimal(item.unitPrice).mul(item.quantity)));
      const itemRevenues = allocateMoney(total, weights);
      order.items.forEach((item, index) => {
        const itemRevenue = itemRevenues[index];
        const itemCost = money(decimal(item.costPrice ?? 0).mul(item.quantity));
        costOfGoods = costOfGoods.plus(itemCost.mul(direction));
        const category = item.product.category.name;
        const row = productRows.get(item.productId) ?? {
          name: item.productName, category, unitsSold: new Prisma.Decimal(0), revenue: new Prisma.Decimal(0), costOfGoods: new Prisma.Decimal(0),
        };
        row.unitsSold = row.unitsSold.plus(decimal(item.quantity).mul(direction));
        row.revenue = row.revenue.plus(itemRevenue.mul(direction));
        row.costOfGoods = row.costOfGoods.plus(itemCost.mul(direction));
        productRows.set(item.productId, row);
        const categoryRow = categoryRows.get(category) ?? { category, unitsSold: new Prisma.Decimal(0), revenue: new Prisma.Decimal(0) };
        categoryRow.unitsSold = categoryRow.unitsSold.plus(decimal(item.quantity).mul(direction));
        categoryRow.revenue = categoryRow.revenue.plus(itemRevenue.mul(direction));
        categoryRows.set(category, categoryRow);
      });
    };
    for (const order of orders) applyOrder(order, 1, order.createdAt);
    for (const order of refunds) applyOrder(order, -1, order.refundedAt ?? order.createdAt);

    const expenseTotal = sumDecimals(expenses.map((expense) => expense.amount));
    const purchaseTotal = sumDecimals(purchases.map((purchase) => purchase.total));
    const stockValue = sumDecimals(products.map((product) => money(product.stock.mul(product.costPrice ?? 0))));
    const expensesByCategory = new Map<string, Prisma.Decimal>();
    for (const expense of expenses) {
      expensesByCategory.set(expense.category.name, (expensesByCategory.get(expense.category.name) ?? new Prisma.Decimal(0)).plus(expense.amount));
    }

    return Response.json({
      from: start.toISOString(),
      to: end.toISOString(),
      summary: {
        orders: orders.length,
        grossRevenue: revenue.toNumber(),
        estimatedProfit: revenue.minus(costOfGoods).toNumber(),
        purchases: purchaseTotal.toNumber(),
        expenseTotal: expenseTotal.toNumber(),
        costOfGoods: costOfGoods.toNumber(),
        netProfit: revenue.minus(costOfGoods).minus(expenseTotal).toNumber(),
        stockValue: stockValue.toNumber(),
      },
      products: Array.from(productRows.values())
        .filter((item) => !item.unitsSold.isZero() || !item.revenue.isZero())
        .map((item) => ({
          name: item.name,
          category: item.category,
          unitsSold: item.unitsSold.toNumber(),
          revenue: item.revenue.toNumber(),
          costOfGoods: item.costOfGoods.toNumber(),
          estimatedProfit: item.revenue.minus(item.costOfGoods).toNumber(),
        }))
        .sort((a, b) => b.revenue - a.revenue),
      categories: Array.from(categoryRows.values())
        .filter((item) => !item.unitsSold.isZero() || !item.revenue.isZero())
        .map((item) => ({ category: item.category, unitsSold: item.unitsSold.toNumber(), revenue: item.revenue.toNumber() }))
        .sort((a, b) => b.revenue - a.revenue),
      salesByDay: Object.fromEntries(Object.entries(salesByDay).map(([day, amount]) => [day, amount.toNumber()])),
      purchases: purchases.map((purchase) => ({
        invoiceNumber: purchase.invoiceNumber,
        supplier: purchase.supplier.name,
        date: purchase.date,
        status: purchase.status,
        total: purchase.total.toNumber(),
        paymentStatus: purchase.paymentStatus,
      })),
      supplierBalances: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        balanceOwed: supplier.balanceOwed.toNumber(),
      })),
      expenses: expenses.map((expense) => ({
        id: expense.id,
        date: expense.date,
        category: expense.category.name,
        amount: expense.amount.toNumber(),
        description: expense.description,
      })),
      expensesByCategory: Array.from(expensesByCategory, ([category, amount]) => ({ category, amount: amount.toNumber() })),
      stockValuation: products.map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        category: product.category.name,
        quantity: product.stock.toNumber(),
        unitCost: product.costPrice?.toNumber() ?? 0,
        value: money(product.stock.mul(product.costPrice ?? 0)).toNumber(),
      })).sort((a, b) => b.value - a.value),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
