import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { shopDb } from "../../src/lib/shop-db";
import { customerCreateInput, saleInput } from "../../src/lib/validation";
import { createCustomer, createCustomerPayment, getCustomerBalance, setCustomerArchived } from "../../src/server/services/customer-service";
import { createOrder } from "../../src/server/services/order-service";
import { normalizeText } from "../../src/server/services/normalize-text";

const prisma = shopDb("main");

afterAll(async () => {
  await prisma.$disconnect();
});

async function createFixture() {
  const suffix = randomUUID();
  const user = await prisma.user.create({
    data: {
      name: "Ledger test user",
      email: `ledger-${suffix}@example.test`,
      passwordHash: "unused-test-hash",
      role: "ADMIN",
    },
  });
  const category = await prisma.category.create({ data: { name: `Ledger test ${suffix}` } });
  const product = await prisma.product.create({
    data: {
      sku: `LEDGER-${suffix}`,
      name: "Ledger test product",
      price: "3.00",
      costPrice: "1.00",
      stock: "10.000",
      reorderLevel: "1.000",
      unit: "PIECE",
      categoryId: category.id,
    },
  });
  return { user, category, product };
}

async function cleanFixture(fixture: Awaited<ReturnType<typeof createFixture>>, customerId?: string) {
  await prisma.$transaction(async (transaction) => {
    if (customerId) {
      await transaction.ledgerEntry.deleteMany({ where: { customerId } });
      await transaction.customerPayment.deleteMany({ where: { customerId } });
      await transaction.customer.delete({ where: { id: customerId } });
    }
    await transaction.order.deleteMany({ where: { userId: fixture.user.id } });
    await transaction.stockMovement.deleteMany({ where: { productId: fixture.product.id } });
    await transaction.product.delete({ where: { id: fixture.product.id } });
    await transaction.category.delete({ where: { id: fixture.category.id } });
    await transaction.user.delete({ where: { id: fixture.user.id } });
  });
}

describe("customer ledger", () => {
  it("finds saved Urdu customer aliases after normalization", async () => {
    const fixture = await createFixture();
    let customerId: string | undefined;
    try {
      const input = customerCreateInput.parse({
        name: "علی رضا",
        phone: null,
        aliases: ["عَلِيّ ۱۲۳"],
      });
      const customer = await prisma.$transaction((transaction) =>
        createCustomer(transaction, input, fixture.user.id),
      );
      customerId = customer.id;
      const alias = await prisma.customerAlias.findFirst({
        where: { normalizedAlias: normalizeText("علي 123") },
        include: { customer: true },
      });
      expect(alias?.customer.id).toBe(customer.id);
      expect(alias?.customer.name).toBe("علی رضا");
    } finally {
      await cleanFixture(fixture, customerId);
    }
  });

  it("tracks opening balances, credit sales, payments, and advances with signed decimals", async () => {
    const fixture = await createFixture();
    let customerId: string | undefined;
    try {
      const input = customerCreateInput.parse({
        name: "Credit test customer",
        openingBalance: "5.00",
      });
      const customer = await prisma.$transaction((transaction) =>
        createCustomer(transaction, input, fixture.user.id),
      );
      customerId = customer.id;
      const sale = saleInput.parse({
        paymentMethod: "CREDIT",
        customerId,
        paidAmount: "4.00",
        discount: "0",
        items: [{ productId: fixture.product.id, quantity: "1" }],
      });
      const order = await prisma.$transaction((transaction) =>
        createOrder(transaction, sale, fixture.user.id),
      );
      expect(order.total.toFixed(2)).toBe("3.24");
      expect((await getCustomerBalance(prisma, customerId)).toFixed(2)).toBe("4.24");

      const paymentInput = { amount: new Prisma.Decimal("6.00"), method: "CASH" as const, note: "test" };
      await prisma.$transaction((transaction) =>
        createCustomerPayment(transaction, customerId!, paymentInput, fixture.user.id),
      );
      expect((await getCustomerBalance(prisma, customerId)).toFixed(2)).toBe("-1.76");
      expect(await prisma.ledgerEntry.count({ where: { customerId, type: "CREDIT_SALE" } })).toBe(1);
      expect(await prisma.ledgerEntry.count({ where: { customerId, type: "PAYMENT", amount: "-6.00" } })).toBe(1);
      expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.product.id } })).stock.toFixed(3)).toBe("9.000");
      await expect(prisma.$transaction((transaction) => setCustomerArchived(transaction, customerId!, true)))
        .rejects.toThrow("Customers with a non-zero balance cannot be archived.");
    } finally {
      await cleanFixture(fixture, customerId);
    }
  });

  it("rolls back a sale when tracked stock is insufficient", async () => {
    const fixture = await createFixture();
    try {
      const sale = saleInput.parse({
        paymentMethod: "CASH",
        items: [{ productId: fixture.product.id, quantity: "11" }],
      });
      await expect(prisma.$transaction((transaction) => createOrder(transaction, sale, fixture.user.id)))
        .rejects.toThrow("Not enough stock");
      expect(await prisma.order.count({ where: { userId: fixture.user.id } })).toBe(0);
      expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.product.id } })).stock.toFixed(3)).toBe("10.000");
    } finally {
      await cleanFixture(fixture);
    }
  });
});
