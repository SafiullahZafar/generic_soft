import { PrismaClient, PaymentMethod } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

const products = [
  { sku: "NS-HOME-001", name: "Ceramic pour-over set", category: "Home", price: 42, costPrice: 18, stock: 18, image: "☕" },
  { sku: "NS-ACC-001", name: "Everyday tote bag", category: "Accessories", price: 28, costPrice: 10, stock: 7, image: "👜" },
  { sku: "NS-HOME-002", name: "Linen table runner", category: "Home", price: 36, costPrice: 14, stock: 24, image: "🪡" },
  { sku: "NS-WELL-001", name: "Botanical candle", category: "Wellness", price: 22, costPrice: 8, stock: 4, image: "🕯️" },
  { sku: "NS-HOME-003", name: "Stoneware mug", category: "Home", price: 18, costPrice: 6, stock: 31, image: "🍵" },
  { sku: "NS-STAT-001", name: "Daily journal", category: "Stationery", price: 16, costPrice: 5, stock: 12, image: "📔" },
  { sku: "NS-ACC-002", name: "Woven market basket", category: "Accessories", price: 54, costPrice: 22, stock: 9, image: "🧺" },
  { sku: "NS-WELL-002", name: "Essential oil blend", category: "Wellness", price: 24, costPrice: 9, stock: 0, image: "🌿" },
];

async function main() {
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "NorthstarAdmin!2026";
  const cashierPassword = process.env.SEED_CASHIER_PASSWORD ?? "NorthstarCashier!2026";
  const categories = Array.from(new Set(products.map((product) => product.category)));
  for (const name of categories) {
    await prisma.category.upsert({ where: { name }, create: { name }, update: {} });
  }

  for (const product of products) {
    const category = await prisma.category.findUniqueOrThrow({ where: { name: product.category } });
    await prisma.product.upsert({
      where: { sku: product.sku },
      create: {
        sku: product.sku,
        name: product.name,
        description: `${product.name}, thoughtfully selected by Northstar Goods.`,
        image: product.image,
        price: product.price,
        costPrice: product.costPrice,
        stock: product.stock,
        categoryId: category.id,
      },
      update: {
        name: product.name,
        price: product.price,
        costPrice: product.costPrice,
        stock: product.stock,
        image: product.image,
        categoryId: category.id,
      },
    });
  }

  const admin = await prisma.user.upsert({
    where: { email: "admin@northstar.local" },
    create: { name: "Jamie Davis", email: "admin@northstar.local", passwordHash: await hash(adminPassword, 12), role: "ADMIN" },
    update: { passwordHash: await hash(adminPassword, 12) },
  });
  await prisma.user.upsert({
    where: { email: "cashier@northstar.local" },
    create: { name: "Alex Morgan", email: "cashier@northstar.local", passwordHash: await hash(cashierPassword, 12), role: "CASHIER" },
    update: { passwordHash: await hash(cashierPassword, 12) },
  });

  if (await prisma.order.count() === 0) {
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
      const subtotal = items.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0);
      const tax = Math.round(subtotal * 0.08 * 100) / 100;
      const createdAt = new Date();
      createdAt.setDate(createdAt.getDate() - Math.floor(index / 2));
      createdAt.setHours(9 + (index % 8), (index * 17) % 60, 0, 0);
      await prisma.order.create({
        data: {
          orderNumber: `NS-DEMO-${String(index + 1).padStart(4, "0")}`,
          userId: admin.id,
          paymentMethod: index % 2 === 0 ? PaymentMethod.CARD : PaymentMethod.CASH,
          subtotal,
          discount: 0,
          tax,
          total: subtotal + tax,
          createdAt,
          items: {
            create: items.map(({ product, quantity }) => ({
              productId: product.id,
              productName: product.name,
              quantity,
              unitPrice: product.price,
            })),
          },
        },
      });
    }
  }
  console.log("Seed complete: sample products, 14 orders, and admin/cashier accounts are ready.");
}

main()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
