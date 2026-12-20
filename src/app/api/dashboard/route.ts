import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import { createDueRecurringExpenses } from "@/lib/recurring-expenses";

function parseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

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

function dateKeysBetween(start: string, end: string) {
  const keys: string[] = [];
  const cursor = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  for (; cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) keys.push(cursor.toISOString().slice(0, 10));
  return keys;
}

type OrderWithItems = Prisma.OrderGetPayload<{
  include: { items: { include: { product: { include: { category: true } } } } };
}>;

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const todayFrom = parseDate(searchParams.get("todayFrom"));
    const todayTo = parseDate(searchParams.get("todayTo"));
    const from = parseDate(searchParams.get("from"));
    const to = parseDate(searchParams.get("to"));
    const timeZone = searchParams.get("timeZone") ?? "UTC";
    if (!todayFrom || !todayTo || !from || !to || todayFrom > todayTo || from > to) {
      return Response.json({ error: "Provide valid local date ranges." }, { status: 400 });
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone });
    } catch {
      return Response.json({ error: "Provide a valid time zone." }, { status: 400 });
    }
    await createDueRecurringExpenses();

    const [todayOrders, todayRefunds, todayExpenses, products, rangeOrders, rangeRefunds, rangeExpenses, totalOrders, allTimeGross] = await Promise.all([
      prisma.order.findMany({ where: { createdAt: { gte: todayFrom, lte: todayTo } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.order.findMany({ where: { refundedAt: { gte: todayFrom, lte: todayTo } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.expense.findMany({ where: { date: { gte: todayFrom, lte: todayTo } }, select: { amount: true } }),
      prisma.product.findMany({
        where: { isActive: true },
        select: { id: true, name: true, stock: true, reorderLevel: true, costPrice: true, category: { select: { name: true } } },
      }),
      prisma.order.findMany({ where: { createdAt: { gte: from, lte: to } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.order.findMany({ where: { refundedAt: { gte: from, lte: to } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.expense.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true, amount: true } }),
      prisma.order.count(),
      prisma.order.aggregate({ _sum: { total: true } }),
    ]);

    const sumTotal = (orders: OrderWithItems[]) => orders.reduce((sum, order) => sum + Number(order.total), 0);
    const sumCost = (orders: OrderWithItems[]) => orders.reduce((sum, order) =>
      sum + order.items.reduce((orderSum, item) => orderSum + Number(item.costPrice ?? 0) * item.quantity, 0), 0);
    const todaySales = sumTotal(todayOrders) - sumTotal(todayRefunds);
    const todayCost = sumCost(todayOrders) - sumCost(todayRefunds);
    const dailySales = new Map<string, number>();
    const dailyExpenses = new Map<string, number>();
    const productTotals = new Map<number, { name: string; units: number; sales: number }>();
    let cogs = 0;
    const addOrderRows = (order: OrderWithItems, direction: 1 | -1) => {
      const day = dateKey(order.createdAt, timeZone);
      dailySales.set(day, (dailySales.get(day) ?? 0) + direction * Number(order.total));
      const itemsSubtotal = order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
      for (const item of order.items) {
        const cost = Number(item.costPrice ?? 0) * item.quantity;
        const allocatedRevenue = itemsSubtotal > 0 ? Number(order.total) * Number(item.unitPrice) * item.quantity / itemsSubtotal : 0;
        cogs += direction * cost;
        const row = productTotals.get(item.productId) ?? { name: item.productName, units: 0, sales: 0 };
        row.units += direction * item.quantity;
        row.sales += direction * allocatedRevenue;
        productTotals.set(item.productId, row);
      }
    };
    for (const order of rangeOrders) addOrderRows(order, 1);
    for (const order of rangeRefunds) {
      const day = dateKey(order.refundedAt!, timeZone);
      dailySales.set(day, (dailySales.get(day) ?? 0) - Number(order.total));
      cogs -= order.items.reduce((sum, item) => sum + Number(item.costPrice ?? 0) * item.quantity, 0);
      for (const item of order.items) {
        const itemsSubtotal = order.items.reduce((sum, orderItem) => sum + Number(orderItem.unitPrice) * orderItem.quantity, 0);
        const allocatedRevenue = itemsSubtotal > 0 ? Number(order.total) * Number(item.unitPrice) * item.quantity / itemsSubtotal : 0;
        const row = productTotals.get(item.productId) ?? { name: item.productName, units: 0, sales: 0 };
        row.units -= item.quantity;
        row.sales -= allocatedRevenue;
        productTotals.set(item.productId, row);
      }
    }
    for (const expense of rangeExpenses) {
      const day = dateKey(expense.date, timeZone);
      dailyExpenses.set(day, (dailyExpenses.get(day) ?? 0) + Number(expense.amount));
    }
    const categoryNames = new Map<number, string>();
    for (const order of [...rangeOrders, ...rangeRefunds]) {
      for (const item of order.items) categoryNames.set(item.productId, item.product.category.name);
    }
    const categoryTotals = new Map<string, number>();
    for (const [productId, row] of productTotals) {
      const name = categoryNames.get(productId);
      if (name) categoryTotals.set(name, (categoryTotals.get(name) ?? 0) + row.sales);
    }
    const expenseTotal = rangeExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
    const startDay = dateKey(from, timeZone);
    const endDay = dateKey(to, timeZone);
    const days = dateKeysBetween(startDay, endDay);
    const completedTotal = Number(allTimeGross._sum.total ?? 0);
    const refundedTotal = await prisma.order.aggregate({ where: { status: "REFUNDED" }, _sum: { total: true } });

    return Response.json({
      today: {
        sales: todaySales,
        expenses: todayExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0),
        costOfGoods: todayCost,
        totalOrders,
        products: products.length,
        lowStock: products.filter((product) => product.stock <= product.reorderLevel).length,
      },
      series: days.map((date) => ({ date, sales: dailySales.get(date) ?? 0, expenses: dailyExpenses.get(date) ?? 0 })),
      topProducts: Array.from(productTotals.values()).filter((row) => row.units > 0).sort((a, b) => b.units - a.units).slice(0, 5),
      categories: Array.from(categoryTotals, ([name, sales]) => ({ name, sales })).filter((row) => row.sales > 0).sort((a, b) => b.sales - a.sales),
      period: {
        sales: Array.from(dailySales.values()).reduce((sum, amount) => sum + amount, 0),
        expenses: expenseTotal,
        costOfGoods: cogs,
        orderCount: rangeOrders.filter((order) => order.status === "COMPLETED").length,
        allTimeSales: completedTotal - Number(refundedTotal._sum.total ?? 0),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
