import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { Prisma } from "@prisma/client";
import { createDueRecurringExpenses } from "@/lib/recurring-expenses";
import { allocateMoney, decimal, money, sumDecimals } from "@/lib/decimal-math";
import { lossesBetween } from "@/server/services/losses";
import { costCorrections } from "@/server/services/usage-service";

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
  const prisma = authorization.db;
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
    await createDueRecurringExpenses(prisma);

    const [todayOrders, todayRefunds, todayExpenses, products, rangeOrders, rangeRefunds, rangeExpenses, totalOrders, allTimeGross, todayLosses, lowMaterials, correction] = await Promise.all([
      prisma.order.findMany({ where: { status: { not: "VOIDED" }, createdAt: { gte: todayFrom, lte: todayTo } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.order.findMany({ where: { refundedAt: { gte: todayFrom, lte: todayTo } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.expense.findMany({ where: { voidedAt: null, date: { gte: todayFrom, lte: todayTo } }, select: { amount: true } }),
      prisma.product.findMany({
        where: { isActive: true, isSystem: false },
        select: { id: true, name: true, stock: true, reorderLevel: true, madeToOrder: true, costPrice: true, category: { select: { name: true } } },
      }),
      prisma.order.findMany({ where: { status: { not: "VOIDED" }, createdAt: { gte: from, lte: to } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.order.findMany({ where: { refundedAt: { gte: from, lte: to } }, include: { items: { include: { product: { include: { category: true } } } } } }),
      prisma.expense.findMany({ where: { voidedAt: null, date: { gte: from, lte: to } }, select: { date: true, amount: true } }),
      prisma.order.count({ where: { status: { not: "VOIDED" } } }),
      prisma.order.aggregate({ where: { status: { not: "VOIDED" } }, _sum: { total: true } }),
      lossesBetween(prisma, todayFrom, todayTo),
      prisma.material.findMany({
        where: { isActive: true, stock: { lte: prisma.material.fields.reorderLevel } },
        select: { id: true, name: true, unit: true, stock: true },
        orderBy: { name: "asc" },
      }),
      costCorrections(prisma, from < todayFrom ? from : todayFrom, to > todayTo ? to : todayTo),
    ]);
    const saleCost = (order: OrderWithItems, item: OrderWithItems["items"][number]) =>
      money(decimal(item.costPrice ?? 0).plus(item.madeToOrder ? correction(item.productId, order.createdAt) : 0).mul(item.quantity));

    const sumTotal = (orders: OrderWithItems[]) => sumDecimals(orders.map((order) => order.total));
    // A refunded dish was already cooked, so its ingredients stay spent.
    const sumCost = (orders: OrderWithItems[], refunded = false) => sumDecimals(orders.flatMap((order) =>
      order.items.filter((item) => !(refunded && item.madeToOrder)).map((item) => saleCost(order, item))));
    const todaySales = sumTotal(todayOrders).minus(sumTotal(todayRefunds));
    const todayCost = sumCost(todayOrders).minus(sumCost(todayRefunds, true));
    const todayTax = sumDecimals(todayOrders.map((order) => order.tax)).minus(sumDecimals(todayRefunds.map((order) => order.tax)));
    const dailySales = new Map<string, Prisma.Decimal>();
    const dailyExpenses = new Map<string, Prisma.Decimal>();
    const productTotals = new Map<number, { name: string; units: Prisma.Decimal; sales: Prisma.Decimal }>();
    let cogs = new Prisma.Decimal(0);
    const addToMap = (map: Map<string, Prisma.Decimal>, key: string, value: Prisma.Decimal) => {
      map.set(key, (map.get(key) ?? new Prisma.Decimal(0)).plus(value));
    };
    const addOrderRows = (order: OrderWithItems, direction: 1 | -1) => {
      const day = dateKey(order.createdAt, timeZone);
      addToMap(dailySales, day, decimal(order.total).mul(direction));
      const weights = order.items.map((item) => money(decimal(item.unitPrice).mul(item.quantity)));
      const revenues = allocateMoney(order.total, weights);
      order.items.forEach((item, index) => {
        const cost = saleCost(order, item);
        cogs = cogs.plus(cost.mul(direction));
        if (item.product.isSystem) return;
        const row = productTotals.get(item.productId) ?? { name: item.productName, units: new Prisma.Decimal(0), sales: new Prisma.Decimal(0) };
        row.units = row.units.plus(decimal(item.quantity).mul(direction));
        row.sales = row.sales.plus(revenues[index].mul(direction));
        productTotals.set(item.productId, row);
      });
    };
    for (const order of rangeOrders) addOrderRows(order, 1);
    for (const order of rangeRefunds) {
      const day = dateKey(order.refundedAt!, timeZone);
      addToMap(dailySales, day, decimal(order.total).negated());
      const weights = order.items.map((item) => money(decimal(item.unitPrice).mul(item.quantity)));
      const revenues = allocateMoney(order.total, weights);
      order.items.forEach((item, index) => {
        if (!item.madeToOrder) cogs = cogs.minus(money(decimal(item.costPrice ?? 0).mul(item.quantity)));
        const row = productTotals.get(item.productId) ?? { name: item.productName, units: new Prisma.Decimal(0), sales: new Prisma.Decimal(0) };
        row.units = row.units.minus(item.quantity);
        row.sales = row.sales.minus(revenues[index]);
        productTotals.set(item.productId, row);
      });
    }
    for (const expense of rangeExpenses) {
      const day = dateKey(expense.date, timeZone);
      addToMap(dailyExpenses, day, decimal(expense.amount));
    }
    const categoryNames = new Map<number, string>();
    for (const order of [...rangeOrders, ...rangeRefunds]) {
      for (const item of order.items) categoryNames.set(item.productId, item.product.category.name);
    }
    const categoryTotals = new Map<string, Prisma.Decimal>();
    for (const [productId, row] of productTotals) {
      const name = categoryNames.get(productId);
      if (name) addToMap(categoryTotals, name, row.sales);
    }
    const expenseTotal = sumDecimals(rangeExpenses.map((expense) => expense.amount));
    const startDay = dateKey(from, timeZone);
    const endDay = dateKey(to, timeZone);
    const days = dateKeysBetween(startDay, endDay);
    const completedTotal = decimal(allTimeGross._sum.total ?? 0);
    const refundedTotal = await prisma.order.aggregate({ where: { status: "REFUNDED", refundedAt: { not: null } }, _sum: { total: true } });
    const todayExpenseTotal = sumDecimals(todayExpenses.map((expense) => expense.amount));

    return Response.json({
      today: {
        sales: todaySales.toFixed(2),
        expenses: todayExpenseTotal.toFixed(2),
        costOfGoods: todayCost.toFixed(2),
        netProfit: todaySales.minus(todayTax).minus(todayCost).minus(todayLosses.total).minus(todayExpenseTotal).toFixed(2),
        totalOrders,
        products: products.length,
        lowStock: products.filter((product) => !product.madeToOrder && product.stock.lte(product.reorderLevel)).length + lowMaterials.length,
      },
      lowMaterials,
      series: days.map((date) => ({ date, sales: (dailySales.get(date) ?? new Prisma.Decimal(0)).toFixed(2), expenses: (dailyExpenses.get(date) ?? new Prisma.Decimal(0)).toFixed(2) })),
      topProducts: Array.from(productTotals.values())
        .filter((row) => row.units.isPositive())
        .sort((a, b) => b.units.comparedTo(a.units))
        .slice(0, 5)
        .map((row) => ({ name: row.name, units: row.units.toFixed(3), sales: row.sales.toFixed(2) })),
      categories: Array.from(categoryTotals, ([name, sales]) => ({ name, sales: sales.toFixed(2) }))
        .filter((row) => decimal(row.sales).isPositive())
        .sort((a, b) => decimal(b.sales).comparedTo(a.sales)),
      period: {
        sales: sumDecimals(Array.from(dailySales.values())).toFixed(2),
        expenses: expenseTotal.toFixed(2),
        costOfGoods: cogs.toFixed(2),
        orderCount: rangeOrders.filter((order) => order.status === "COMPLETED").length,
        allTimeSales: completedTotal.minus(refundedTotal._sum.total ?? 0).toFixed(2),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
