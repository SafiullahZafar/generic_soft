import { ExpensePaymentMethod, OrderPaymentMethod, PaymentMethod, PrismaClient, PurchaseStatus, type ProductUnit } from "@prisma/client";
import { hash } from "bcryptjs";
import { calculateLineTotals, calculateOrderTotals, decimal } from "../src/lib/decimal-math";
import { aliasRows } from "../src/server/services/aliases";
import { MAIN_SHOP, requiredSeedPassword, seedAccounts } from "./accounts";

const prisma = new PrismaClient();

const products: { sku: string; name: string; category: string; price: number; costPrice: number; stock: number; image: string; unit?: ProductUnit }[] = [
  { sku: "NS-HOME-001", name: "Ceramic pour-over set", category: "Home", price: 42, costPrice: 18, stock: 18, image: "☕" },
  { sku: "NS-ACC-001", name: "Everyday tote bag", category: "Accessories", price: 28, costPrice: 10, stock: 7, image: "👜" },
  { sku: "NS-HOME-002", name: "Linen table runner", category: "Home", price: 36, costPrice: 14, stock: 24, image: "🪡" },
  { sku: "NS-WELL-001", name: "Botanical candle", category: "Wellness", price: 22, costPrice: 8, stock: 4, image: "🕯️" },
  { sku: "NS-HOME-003", name: "Stoneware mug", category: "Home", price: 18, costPrice: 6, stock: 31, image: "🍵" },
  { sku: "NS-STAT-001", name: "Daily journal", category: "Stationery", price: 16, costPrice: 5, stock: 12, image: "📔" },
  { sku: "NS-ACC-002", name: "Woven market basket", category: "Accessories", price: 54, costPrice: 22, stock: 9, image: "🧺" },
  { sku: "NS-WELL-002", name: "Essential oil blend", category: "Wellness", price: 24, costPrice: 9, stock: 0, image: "🌿" },
  { sku: "NS-GROC-001", name: "Chicken", category: "Grocery", price: 8.5, costPrice: 6, stock: 25, image: "🍗", unit: "KG" },
  { sku: "NS-GROC-002", name: "Beef", category: "Grocery", price: 12, costPrice: 9, stock: 18, image: "🥩", unit: "KG" },
  { sku: "NS-GROC-003", name: "Wheat flour", category: "Grocery", price: 2, costPrice: 1.4, stock: 40, image: "🌾", unit: "KG" },
  { sku: "NS-GROC-004", name: "Sugar", category: "Grocery", price: 1.8, costPrice: 1.2, stock: 35, image: "🧂", unit: "KG" },
  { sku: "NS-GROC-005", name: "Ghee", category: "Grocery", price: 7.5, costPrice: 5.5, stock: 15, image: "🫙", unit: "LITER" },
  { sku: "NS-GROC-006", name: "Milk", category: "Grocery", price: 1.6, costPrice: 1.1, stock: 22, image: "🥛", unit: "LITER" },
  { sku: "NS-GROC-007", name: "Eggs", category: "Grocery", price: 0.35, costPrice: 0.22, stock: 120, image: "🥚" },
];

const productAliases: Record<string, string[]> = {
  "NS-GROC-001": ["murghi", "مرغی"],
  "NS-GROC-002": ["gosht", "گوشت"],
  "NS-GROC-003": ["atta", "آٹا"],
  "NS-GROC-004": ["cheeni", "چینی"],
  "NS-GROC-005": ["ghee", "گھی"],
  "NS-GROC-006": ["doodh", "دودھ"],
  "NS-GROC-007": ["anday", "انڈے"],
};

const suppliers = [
  { name: "Meadow & Stone Supply", phone: "+1 415 555 0134", email: "hello@meadowstone.example", address: "San Francisco, CA" },
  { name: "Common Thread Wholesale", phone: "+1 415 555 0181", email: "orders@commonthread.example", address: "Oakland, CA" },
  { name: "Juniper Paper Co.", phone: "+1 415 555 0162", email: "trade@juniperpaper.example", address: "Berkeley, CA" },
];

const expenseCategoryNames = ["General", "Rent", "Salaries", "Electricity", "Internet", "Transport", "Maintenance", "Other"];
const expenseCategoryAliases: Record<string, string[]> = {
  General: ["gas"],
  Rent: ["kiraya", "کرایہ"],
  Salaries: ["tankhwah", "تنخواہ"],
  Electricity: ["bijli"],
};

async function main() {
  const adminPassword = requiredSeedPassword("SEED_ADMIN_PASSWORD");
  const managerPassword = requiredSeedPassword("SEED_MANAGER_PASSWORD");
  const cashierPassword = requiredSeedPassword("SEED_CASHIER_PASSWORD");
  await seedAccounts(prisma);
  const categories = Array.from(new Set(products.map((product) => product.category)));
  for (const name of categories) {
    await prisma.category.upsert({ where: { shopId_name: { shopId: MAIN_SHOP, name } }, create: { name }, update: {} });
  }

  for (const product of products) {
    const category = await prisma.category.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: product.category } } });
    const savedProduct = await prisma.product.upsert({
      where: { shopId_sku: { shopId: MAIN_SHOP, sku: product.sku } },
      create: {
        sku: product.sku,
        name: product.name,
        description: `${product.name}, thoughtfully selected by Northstar Goods.`,
        image: product.image,
        price: decimal(product.price),
        costPrice: decimal(product.costPrice),
        stock: decimal(product.stock),
        categoryId: category.id,
        unit: product.unit ?? "PIECE",
      },
      update: {
        name: product.name,
        price: decimal(product.price),
        costPrice: decimal(product.costPrice),
        stock: decimal(product.stock),
        image: product.image,
        categoryId: category.id,
        unit: product.unit ?? "PIECE",
      },
    });
    const aliases = aliasRows(productAliases[product.sku] ?? []);
    if (aliases.length) {
      await prisma.productAlias.createMany({
        data: aliases.map((alias) => ({ productId: savedProduct.id, ...alias })),
        skipDuplicates: true,
      });
    }
  }

  const systemCategory = await prisma.category.upsert({
    where: { shopId_name: { shopId: MAIN_SHOP, name: "General" } },
    create: { name: "General" },
    update: {},
  });
  await prisma.product.upsert({
    where: { shopId_sku: { shopId: MAIN_SHOP, sku: "SYSTEM-QUICK-SALE" } },
    create: {
      sku: "SYSTEM-QUICK-SALE",
      name: "Quick sale",
      price: decimal("0.01"),
      costPrice: decimal("0"),
      stock: decimal("0"),
      reorderLevel: decimal("0"),
      trackStock: false,
      isSystem: true,
      categoryId: systemCategory.id,
    },
    update: {
      name: "Quick sale",
      trackStock: false,
      isSystem: true,
      categoryId: systemCategory.id,
    },
  });

  const admin = await prisma.user.upsert({
    where: { email: "admin@northstar.local" },
    create: { name: "Jamie Davis", email: "admin@northstar.local", passwordHash: await hash(adminPassword, 12), role: "ADMIN" },
    update: { passwordHash: await hash(adminPassword, 12) },
  });
  const manager = await prisma.user.upsert({
    where: { email: "manager@northstar.local" },
    create: { name: "Morgan Lee", email: "manager@northstar.local", passwordHash: await hash(managerPassword, 12), role: "MANAGER" },
    update: { passwordHash: await hash(managerPassword, 12), role: "MANAGER" },
  });
  await prisma.user.upsert({
    where: { email: "cashier@northstar.local" },
    create: { name: "Alex Morgan", email: "cashier@northstar.local", passwordHash: await hash(cashierPassword, 12), role: "CASHIER" },
    update: { passwordHash: await hash(cashierPassword, 12) },
  });

  for (const name of expenseCategoryNames) {
    const category = await prisma.expenseCategory.upsert({
      where: { shopId_name: { shopId: MAIN_SHOP, name } },
      create: { name, isSystem: true },
      update: { isSystem: true },
    });
    const aliases = aliasRows(expenseCategoryAliases[name] ?? []);
    if (aliases.length) {
      await prisma.expenseCategoryAlias.createMany({
        data: aliases.map((alias) => ({ categoryId: category.id, ...alias })),
        skipDuplicates: true,
      });
    }
  }
  await prisma.storeSettings.upsert({
    where: { shopId: MAIN_SHOP },
    create: { businessName: "Northstar Goods", address: "18 Valencia Street, San Francisco, CA", phone: "+1 415 555 0140", currency: "USD", taxRate: decimal("8") },
    update: {},
  });

  const seededSuppliers = await Promise.all(suppliers.map((supplier) => prisma.supplier.upsert({
    where: { shopId_email: { shopId: MAIN_SHOP, email: supplier.email } },
    create: supplier,
    update: { name: supplier.name, phone: supplier.phone, address: supplier.address, isActive: true },
  })));

  if (await prisma.purchase.count({ where: { shopId: MAIN_SHOP } }) === 0) {
    const catalog = await prisma.product.findMany({ where: { shopId: MAIN_SHOP } });
    const bySku = new Map(catalog.map((product) => [product.sku, product]));
    const purchaseSeeds = [
      { invoiceNumber: "INV-DEMO-1001", supplier: seededSuppliers[0], status: PurchaseStatus.RECEIVED, dateOffset: 12, amountPaid: 100, method: PaymentMethod.CARD, items: [["NS-HOME-001", 8, 17], ["NS-HOME-003", 12, 5.5]] as const },
      { invoiceNumber: "INV-DEMO-1002", supplier: seededSuppliers[1], status: PurchaseStatus.RECEIVED, dateOffset: 7, amountPaid: 0, method: PaymentMethod.CASH, items: [["NS-ACC-001", 10, 9.5], ["NS-ACC-002", 4, 20]] as const },
      { invoiceNumber: "INV-DEMO-1003", supplier: seededSuppliers[2], status: PurchaseStatus.PENDING, dateOffset: 1, amountPaid: 0, method: PaymentMethod.CARD, items: [["NS-STAT-001", 20, 4.5], ["NS-WELL-002", 12, 8]] as const },
    ];
    for (const sample of purchaseSeeds) {
      const items = sample.items.map(([sku, quantity, costPrice]) => {
        const product = bySku.get(sku);
        if (!product) throw new Error(`Seed purchase product ${sku} was not found.`);
        return { product, quantity, costPrice };
      });
      const { total } = calculateLineTotals(items.map((item) => ({ unitCost: item.costPrice, quantity: item.quantity })));
      const amountPaid = decimal(sample.amountPaid);
      const purchaseDate = new Date();
      purchaseDate.setDate(purchaseDate.getDate() - sample.dateOffset);
      await prisma.$transaction(async (transaction) => {
        const purchase = await transaction.purchase.create({
          data: {
            invoiceNumber: sample.invoiceNumber,
            supplierId: sample.supplier.id,
            status: sample.status,
            paymentStatus: amountPaid.gte(total) ? "PAID" : amountPaid.isPositive() ? "PARTIAL" : "UNPAID",
            date: purchaseDate,
            subtotal: total,
            total,
            amountPaid,
            items: { create: items.map((item) => ({ productId: item.product.id, quantity: decimal(item.quantity), costPrice: decimal(item.costPrice) })) },
            ...(amountPaid.isPositive() ? { payments: { create: { supplierId: sample.supplier.id, amount: amountPaid, method: sample.method, note: `Initial payment for ${sample.invoiceNumber}` } } } : {}),
          },
        });
        await transaction.supplier.update({
          where: { id: sample.supplier.id },
          data: { balanceOwed: { increment: total.minus(amountPaid) } },
        });
        if (sample.status === PurchaseStatus.RECEIVED) {
          for (const item of items) {
            await transaction.product.update({
              where: { id: item.product.id },
              data: { stock: { increment: decimal(item.quantity) }, costPrice: decimal(item.costPrice) },
            });
            await transaction.stockMovement.create({
              data: {
                productId: item.product.id,
                userId: manager.id,
                type: "PURCHASE_RECEIVED",
                quantity: decimal(item.quantity),
                reason: "Purchase received",
                note: `Invoice ${purchase.invoiceNumber}`,
                createdAt: purchaseDate,
              },
            });
          }
        }
      });
    }
  }

  if (await prisma.expense.count({ where: { shopId: MAIN_SHOP } }) === 0) {
    const now = new Date();
    const rentCategory = await prisma.expenseCategory.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: "Rent" } } });
    const salariesCategory = await prisma.expenseCategory.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: "Salaries" } } });
    const electricityCategory = await prisma.expenseCategory.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: "Electricity" } } });
    const internetCategory = await prisma.expenseCategory.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: "Internet" } } });
    await prisma.$transaction(async (transaction) => {
      const recurringRows = [
        { categoryId: rentCategory.id, amount: 3200, description: "Monthly store rent", dayOfMonth: 1, paymentMethod: ExpensePaymentMethod.BANK_TRANSFER },
        { categoryId: salariesCategory.id, amount: 5400, description: "Monthly team payroll", dayOfMonth: 15, paymentMethod: ExpensePaymentMethod.BANK_TRANSFER },
      ];
      for (const ruleInput of recurringRows) {
        const rule = await transaction.recurringExpense.create({
          data: { ...ruleInput, amount: decimal(ruleInput.amount), lastGeneratedAt: new Date(now.getFullYear(), now.getMonth(), ruleInput.dayOfMonth, 9) },
        });
        await transaction.expense.create({
          data: {
            recurringExpenseId: rule.id,
            categoryId: rule.categoryId,
            amount: decimal(rule.amount),
            description: rule.description,
            date: rule.lastGeneratedAt!,
            paymentMethod: rule.paymentMethod,
            createdById: admin.id,
          },
        });
      }
      await transaction.expense.createMany({
        data: [
          { categoryId: electricityCategory.id, amount: decimal("186.45"), description: "December electricity bill", date: new Date(now.getFullYear(), now.getMonth(), 8), paymentMethod: ExpensePaymentMethod.BANK_TRANSFER, createdById: admin.id },
          { categoryId: internetCategory.id, amount: decimal("79.99"), description: "Business internet", date: new Date(now.getFullYear(), now.getMonth(), 4), paymentMethod: ExpensePaymentMethod.CARD, createdById: admin.id },
          { categoryId: await prisma.expenseCategory.findUniqueOrThrow({ where: { shopId_name: { shopId: MAIN_SHOP, name: "Transport" } } }).then((category) => category.id), amount: decimal("42"), description: "Local delivery and pickup", date: new Date(now.getFullYear(), now.getMonth(), 11), paymentMethod: ExpensePaymentMethod.CASH, createdById: manager.id },
        ],
      });
    });
  }

  if (await prisma.order.count({ where: { shopId: MAIN_SHOP } }) === 0) {
    const catalog = await prisma.product.findMany({ where: { isActive: true } });
    const bySku = new Map(catalog.map((product) => [product.sku, product]));
    const sampleSales = [
      [["NS-HOME-001", 1], ["NS-HOME-003", 2]],
      [["NS-ACC-001", 1]],
      [["NS-HOME-002", 1], ["NS-WELL-001", 1]],
      [["NS-STAT-001", 2]],
      [["NS-ACC-002", 1]],
      [["NS-HOME-003", 2], ["NS-WELL-002", 1]],
      [["NS-HOME-001", 1], ["NS-STAT-001", 1]],
      [["NS-ACC-001", 2], ["NS-HOME-003", 1]],
      [["NS-WELL-001", 2]],
      [["NS-HOME-002", 1], ["NS-ACC-002", 1]],
      [["NS-STAT-001", 3], ["NS-HOME-003", 1]],
      [["NS-HOME-001", 1], ["NS-ACC-001", 1]],
      [["NS-WELL-002", 2], ["NS-HOME-003", 2]],
      [["NS-HOME-002", 1]],
    ] as const;
    for (const [index, sale] of sampleSales.entries()) {
      const items = sale.map(([sku, quantity]) => {
        const product = bySku.get(sku);
        if (!product) throw new Error(`Seed product ${sku} was not found.`);
        return { product, quantity };
      });
      const totals = calculateOrderTotals(items.map(({ product, quantity }) => ({ unitPrice: product.price, quantity })), "0", "8");
      const createdAt = new Date();
      createdAt.setDate(createdAt.getDate() - Math.floor(index / 2));
      createdAt.setHours(9 + (index % 8), (index * 17) % 60, 0, 0);
      const createdOrder = await prisma.order.create({
        data: {
          orderNumber: `NS-DEMO-${String(index + 1).padStart(4, "0")}`,
          userId: admin.id,
          paymentMethod: index % 2 === 0 ? OrderPaymentMethod.CARD : OrderPaymentMethod.CASH,
          paidAmount: totals.total,
          source: "pos",
          subtotal: totals.subtotal,
          discount: decimal("0"),
          tax: totals.tax,
          total: totals.total,
          createdAt,
          items: {
            create: items.map(({ product, quantity }) => ({
              productId: product.id,
              productName: product.name,
              quantity: decimal(quantity),
              unitPrice: product.price,
              costPrice: product.costPrice,
            })),
          },
        },
      });
      await prisma.stockMovement.createMany({
        data: items.map(({ product, quantity }) => ({
          productId: product.id,
          userId: admin.id,
          type: "SALE",
          quantity: decimal(quantity).negated(),
          reason: "Sale",
          note: `Order ${createdOrder.orderNumber}`,
          createdAt,
        })),
      });
    }
  }
  console.log("Seed complete: sample products, sales, purchases, expenses, suppliers, and admin/manager/cashier accounts are ready.");
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
