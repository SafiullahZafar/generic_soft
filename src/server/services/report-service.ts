import { Prisma, type PrismaClient } from "@prisma/client";
import { allocateMoney, decimal, money, sumDecimals } from "@/lib/decimal-math";
import { lossesBetween } from "@/server/services/losses";
import { costCorrections } from "@/server/services/usage-service";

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

/** Sales, costs, losses and profit between two moments. */
export async function buildReport(db: PrismaClient, start: Date, end: Date, timeZone: string) {
  const [orders, refunds, purchases, expenses, suppliers, products, materials, materialsBought, losses, correction, learning] = await Promise.all([
    db.order.findMany({
      where: { status: { not: "VOIDED" }, createdAt: { gte: start, lte: end } },
      include: { items: { include: { product: { include: { category: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    db.order.findMany({
      where: { refundedAt: { gte: start, lte: end } },
      include: { items: { include: { product: { include: { category: true } } } } },
      orderBy: { refundedAt: "asc" },
    }),
    db.purchase.findMany({
      where: { date: { gte: start, lte: end }, status: { not: "CANCELLED" } },
      include: { supplier: true, items: { include: { product: true } } },
      orderBy: { date: "desc" },
    }),
    db.expense.findMany({
      where: { voidedAt: null, date: { gte: start, lte: end } },
      include: { category: true },
      orderBy: { date: "desc" },
    }),
    db.supplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.product.findMany({ where: { isActive: true, isSystem: false, madeToOrder: false }, include: { category: true } }),
    db.material.findMany({ where: { isActive: true, stock: { gt: 0 } }, select: { id: true, name: true, unit: true, stock: true, averageCost: true } }),
    db.materialEntry.aggregate({ where: { type: "BUY", date: { gte: start, lte: end } }, _sum: { total: true } }),
    lossesBetween(db, start, end),
    costCorrections(db, start, end),
    db.material.findMany({
      where: { isActive: true, recipes: { some: { quantity: 0, product: { isActive: true } } } }, select: { name: true }, orderBy: { name: "asc" },
    }),
  ]);

  const zero = new Prisma.Decimal(0);
  const newRow = (name: string, category: string) => ({ name, category, unitsSold: zero, revenue: zero, tax: zero, costOfGoods: zero });
  const productRows = new Map<number, ReturnType<typeof newRow>>();
  const categoryRows = new Map<string, { category: string; unitsSold: Prisma.Decimal; revenue: Prisma.Decimal }>();
  const salesByDay: Record<string, Prisma.Decimal> = {};
  let revenue = new Prisma.Decimal(0);
  let tax = new Prisma.Decimal(0);
  let costOfGoods = new Prisma.Decimal(0);
  const applyOrder = (order: ReportOrder, direction: 1 | -1, day: Date) => {
    const total = decimal(order.total);
    revenue = revenue.plus(total.mul(direction));
    tax = tax.plus(order.tax.mul(direction));
    const key = dateKey(day, timeZone);
    salesByDay[key] = (salesByDay[key] ?? new Prisma.Decimal(0)).plus(total.mul(direction));
    const weights = order.items.map((item) => money(decimal(item.unitPrice).mul(item.quantity)));
    const itemRevenues = allocateMoney(total, weights);
    const itemTaxes = allocateMoney(order.tax, weights);
    order.items.forEach((item, index) => {
      const itemRevenue = itemRevenues[index];
      // A refunded dish was already cooked, so its ingredients stay spent.
      const spent = direction === -1 && item.madeToOrder;
      const correct = direction === 1 && item.madeToOrder ? correction(item.productId, order.createdAt) : zero;
      const itemCost = spent ? zero : money(decimal(item.costPrice ?? 0).plus(correct).mul(item.quantity));
      costOfGoods = costOfGoods.plus(itemCost.mul(direction));
      if (item.product.isSystem) return;
      const category = item.product.category.name;
      const row = productRows.get(item.productId) ?? newRow(item.productName, category);
      row.unitsSold = row.unitsSold.plus(decimal(item.quantity).mul(direction));
      row.revenue = row.revenue.plus(itemRevenue.mul(direction));
      row.tax = row.tax.plus(itemTaxes[index].mul(direction));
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

  for (const product of products) {
    // Something lost but never sold is still a loss on that product.
    if (losses.byProduct.has(product.id) && !productRows.has(product.id)) {
      productRows.set(product.id, newRow(product.name, product.category.name));
    }
  }
  const grossProfit = revenue.minus(tax).minus(costOfGoods);
  const expenseTotal = sumDecimals(expenses.map((expense) => expense.amount));
  const purchaseTotal = sumDecimals(purchases.map((purchase) => purchase.total));
  const stockValue = sumDecimals([
    ...products.map((product) => money(product.stock.mul(product.costPrice ?? 0))),
    ...materials.map((material) => money(material.stock.mul(material.averageCost))),
  ]);
  const expensesByCategory = new Map<string, Prisma.Decimal>();
  for (const expense of expenses) {
    expensesByCategory.set(expense.category.name, (expensesByCategory.get(expense.category.name) ?? new Prisma.Decimal(0)).plus(expense.amount));
  }

  return {
    from: start.toISOString(),
    to: end.toISOString(),
    summary: {
      orders: orders.length,
      grossRevenue: revenue.toFixed(2),
      tax: tax.toFixed(2),
      estimatedProfit: grossProfit.toFixed(2),
      waste: losses.total.toFixed(2),
      materialsBought: money(materialsBought._sum.total ?? 0).toFixed(2),
      purchases: purchaseTotal.toFixed(2),
      expenseTotal: expenseTotal.toFixed(2),
      costOfGoods: costOfGoods.toFixed(2),
      netProfit: grossProfit.minus(losses.total).minus(expenseTotal).toFixed(2),
      stockValue: stockValue.toFixed(2),
    },
    /** Raw materials whose use is not known yet, so their cost is still missing. */
    learning: learning.map((material) => material.name),
    products: Array.from(productRows, ([productId, row]) => ({ productId, waste: losses.byProduct.get(productId) ?? zero, ...row }))
      .filter((item) => [item.unitsSold, item.revenue, item.costOfGoods, item.waste].some((value) => !value.isZero()))
      .map((item) => ({
        productId: item.productId,
        name: item.name,
        category: item.category,
        unitsSold: item.unitsSold.toFixed(3),
        revenue: item.revenue.toFixed(2),
        costOfGoods: item.costOfGoods.toFixed(2),
        netSales: item.revenue.minus(item.tax).toFixed(2),
        waste: item.waste.toFixed(2),
        estimatedProfit: item.revenue.minus(item.tax).minus(item.costOfGoods).minus(item.waste).toFixed(2),
      }))
      .sort((a, b) => decimal(b.revenue).comparedTo(a.revenue)),
    categories: Array.from(categoryRows.values())
      .filter((item) => !item.unitsSold.isZero() || !item.revenue.isZero())
      .map((item) => ({ category: item.category, unitsSold: item.unitsSold.toFixed(3), revenue: item.revenue.toFixed(2) }))
      .sort((a, b) => decimal(b.revenue).comparedTo(a.revenue)),
    salesByDay: Object.fromEntries(Object.entries(salesByDay).map(([day, amount]) => [day, amount.toFixed(2)])),
    purchases: purchases.map((purchase) => ({
      invoiceNumber: purchase.invoiceNumber,
      supplier: purchase.supplier.name,
      date: purchase.date,
      status: purchase.status,
      total: purchase.total.toFixed(2),
      paymentStatus: purchase.paymentStatus,
    })),
    supplierBalances: suppliers.map((supplier) => ({
      id: supplier.id,
      name: supplier.name,
      balanceOwed: supplier.balanceOwed.toFixed(2),
    })),
    expenses: expenses.map((expense) => ({
      id: expense.id,
      date: expense.date,
      category: expense.category.name,
      amount: expense.amount.toFixed(2),
      description: expense.description,
    })),
    expensesByCategory: Array.from(expensesByCategory, ([category, amount]) => ({ category, amount: amount.toFixed(2) })),
    stockValuation: [...products.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      category: product.category.name,
      quantity: product.stock.toFixed(3),
      unitCost: product.costPrice?.toFixed(2) ?? "0.00",
      value: money(product.stock.mul(product.costPrice ?? 0)).toFixed(2),
    })), ...materials.map((material) => ({
      // Negative, so it cannot be mistaken for a product.
      id: -material.id,
      name: material.name,
      sku: "",
      category: "Raw material",
      quantity: material.stock.toFixed(3),
      unitCost: material.averageCost.toFixed(2),
      value: money(material.stock.mul(material.averageCost)).toFixed(2),
    }))].sort((a, b) => decimal(b.value).comparedTo(a.value)),
  };
}

/** What customers owe, and what they paid in advance. */
export async function listReceivables(db: PrismaClient) {
  const balances = await db.ledgerEntry.groupBy({
    by: ["customerId"],
    _sum: { amount: true },
  });
  const nonZeroBalances = balances
    .map((entry) => ({ customerId: entry.customerId, balance: new Prisma.Decimal(entry._sum.amount ?? 0) }))
    .filter((entry) => !entry.balance.isZero());
  const customers = await db.customer.findMany({
    where: { archived: false, id: { in: nonZeroBalances.map((entry) => entry.customerId) } },
    select: { id: true, name: true, phone: true },
    orderBy: { name: "asc" },
  });
  const balanceById = new Map(nonZeroBalances.map((entry) => [entry.customerId, entry.balance]));
  const rows = customers.map((customer) => ({
    ...customer,
    balance: balanceById.get(customer.id) ?? new Prisma.Decimal(0),
  }));
  const due = rows.reduce(
    (sum, customer) => sum.plus(customer.balance.isPositive() ? customer.balance : 0),
    new Prisma.Decimal(0),
  );
  const advances = rows.reduce(
    (sum, customer) => sum.plus(customer.balance.isNegative() ? customer.balance.negated() : 0),
    new Prisma.Decimal(0),
  );
  return { customers: rows, totalReceivable: due, totalAdvance: advances };
}
