import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { shopDb } from "../../src/lib/shop-db";
import { deleteDemo, startDemo } from "../../src/server/demo-service";
import { createAccount, deleteAccount, listAccounts, sendMessage, updateAccount } from "../../src/server/control-service";
import { commandUsage, countCommand, giveBackCommand } from "../../src/server/voice/limits";

const prisma = new PrismaClient();
const created: string[] = [];
process.env.VOICE_MAX_PER_MINUTE = "1000";
process.env.VOICE_MAX_PER_HOUR = "1000";
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";

const visit = (address?: string) =>
  new Request("http://localhost/api/auth/demo", { method: "POST", headers: address ? { "x-forwarded-for": address } : {} });

async function demo() {
  const user = await startDemo(visit(), "MART");
  created.push(user.id);
  return user;
}

async function staff(data: { isSuperAdmin?: boolean } = {}) {
  const user = await prisma.user.create({
    data: { name: "Staff", email: `staff-${randomUUID()}@example.test`, passwordHash: "x", role: "ADMIN", ...data },
  });
  created.push(user.id);
  return user;
}

beforeEach(async () => {
  await prisma.systemSettings.upsert({
    where: { id: 1 },
    create: { id: 1 },
    update: { demoEnabled: true, demoVoiceLimit: 4, demoTextLimit: 4 },
  });
});

afterEach(async () => {
  for (const id of created.splice(0)) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (user?.isDemo) await deleteDemo(id);
    else if (user) {
      await prisma.order.deleteMany({ where: { userId: id } });
      await prisma.user.delete({ where: { id } });
    }
  }
});
afterAll(() => prisma.$disconnect());

describe("shops", () => {
  it("keeps every demo user's data private, also inside a transaction", async () => {
    const [one, two] = [await demo(), await demo()];
    const [first, second, main] = [shopDb(one.shopId), shopDb(two.shopId), shopDb("main")];
    const category = await first.category.findFirstOrThrow();
    const product = await first.product.create({
      data: { name: "Only mine", sku: "MINE-1", price: "5", stock: "1", image: "", categoryId: category.id },
    });
    expect(await first.product.count()).toBe(6);
    expect(await second.product.count()).toBe(5);
    expect(await main.product.count({ where: { sku: "MINE-1" } })).toBe(0);

    await second.$transaction(async (transaction) => {
      expect(await transaction.product.findUnique({ where: { id: product.id } })).toBeNull();
      expect(await transaction.product.findMany({ where: { OR: [{ id: product.id }, { sku: "MINE-1" }] } })).toEqual([]);
      expect((await transaction.product.updateMany({ where: { id: product.id }, data: { price: "1" } })).count).toBe(0);
      expect((await transaction.product.deleteMany({ where: { id: product.id } })).count).toBe(0);
      expect((await transaction.product.aggregate({ where: { id: product.id }, _count: true }))._count).toBe(0);
    });
    await expect(second.product.update({ where: { id: product.id }, data: { price: "1" } })).rejects.toThrow();
    await expect(second.product.delete({ where: { id: product.id } })).rejects.toThrow();
    expect(await prisma.product.findUnique({ where: { id: product.id } })).toMatchObject({ shopId: one.shopId });
  });

  it("cannot move data to another shop", async () => {
    const one = await demo();
    const db = shopDb(one.shopId);
    const category = await db.category.create({ data: { name: "Moved", shopId: "main" } });
    expect(category.shopId).toBe(one.shopId);
    expect((await db.category.update({ where: { id: category.id }, data: { shopId: "main" } })).shopId).toBe(one.shopId);
  });

  it("deletes one demo shop without touching another", async () => {
    const [one, two] = [await demo(), await demo()];
    await deleteDemo(one.id);
    expect(await prisma.product.count({ where: { shopId: one.shopId } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: one.id } })).toBeNull();
    expect(await prisma.product.count({ where: { shopId: two.shopId } })).toBe(5);
    const real = await staff();
    await expect(deleteDemo(real.id)).rejects.toThrow("Only demo shops");
  });

  it("numbers demo users, limits new ones per network and can be closed", async () => {
    const one = await demo();
    expect(one.name).toMatch(/^demo_\d+$/);
    const address = `203.0.113.${Math.floor(Math.random() * 250)}`;
    for (let index = 0; index < 10; index += 1) created.push((await startDemo(visit(address), "MART")).id);
    await expect(startDemo(visit(address), "MART")).rejects.toMatchObject({ status: 429 });
    await prisma.systemSettings.update({ where: { id: 1 }, data: { demoEnabled: false } });
    await expect(startDemo(visit(), "MART")).rejects.toMatchObject({ status: 403 });
  }, 60_000);
});

describe("command limits", () => {
  it("gives a demo user 4 voice and 4 text commands per hour, counted separately", async () => {
    const user = await demo();
    for (let index = 0; index < 4; index += 1) await countCommand(user.id, "voice");
    await expect(countCommand(user.id, "voice")).rejects.toMatchObject({ status: 429 });
    expect(await commandUsage(user.id, "voice")).toMatchObject({ limit: 4, left: 0, nextAt: expect.any(Date) });
    expect(await commandUsage(user.id, "text")).toEqual({ limit: 4, left: 4, nextAt: null });
    const { id } = await countCommand(user.id, "text");
    expect(await commandUsage(user.id, "text")).toMatchObject({ left: 3 });
    await giveBackCommand(id);
    expect(await commandUsage(user.id, "text")).toMatchObject({ left: 4 });
  });

  it("frees commands after an hour", async () => {
    const user = await demo();
    await prisma.voiceRequestLog.createMany({
      data: Array.from({ length: 4 }, () => ({ userId: user.id, kind: "voice", createdAt: new Date(Date.now() - 3_601_000) })),
    });
    expect(await commandUsage(user.id, "voice")).toMatchObject({ left: 4 });
    await countCommand(user.id, "voice");
  });

  it("lets only the allowed number through when commands arrive together", async () => {
    const user = await demo();
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => countCommand(user.id, "text")));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(4);
  });

  it("follows the limit the super admin set for one user: number, unlimited or off", async () => {
    const [boss, user, worker] = [await staff({ isSuperAdmin: true }), await demo(), await staff()];
    await updateAccount(boss.id, user.id, { voiceLimit: -1, textLimit: 0 });
    for (let index = 0; index < 6; index += 1) await countCommand(user.id, "voice");
    await expect(countCommand(user.id, "text")).rejects.toThrow("switched off");
    await updateAccount(boss.id, worker.id, { textLimit: 1 });
    await countCommand(worker.id, "text");
    await expect(countCommand(worker.id, "text")).rejects.toThrow("all 1 typed commands");
    await countCommand(worker.id, "voice");
    // The list always shows a real number, also for users without a limit of their own.
    const { accounts, demos } = await listAccounts();
    expect(accounts.find((item) => item.id === worker.id)).toMatchObject({ voiceLimit: 1000, textLimit: 1, voiceUsed: 1 });
    expect(demos.find((item) => item.id === user.id)).toMatchObject({ voiceLimit: -1, textLimit: 0 });
  });
});

describe("super admin", () => {
  it("edits an account and ends its open sessions when the password changes", async () => {
    const [boss, worker] = [await staff({ isSuperAdmin: true }), await staff()];
    const email = `new-${randomUUID()}@example.test`;
    const { user } = await updateAccount(boss.id, worker.id, { email, password: "a-new-long-password", features: ["Sales"] });
    expect(user).toMatchObject({ email, features: "Sales", sessionVersion: worker.sessionVersion + 1 });
    expect(user.passwordHash).not.toBe(worker.passwordHash);
  });

  it("gives each new admin a private shop that other admins cannot see", async () => {
    const boss = await staff({ isSuperAdmin: true });
    const input = (name: string, shopId: string) =>
      ({ name, email: `${name}-${randomUUID()}@example.test`, password: "a-new-long-password", role: "ADMIN" as const, shopId });
    const [one, two] = [await createAccount(input("one", "new")), await createAccount(input("two", "new"))];
    created.push(one.id, two.id);
    try {
      expect(new Set([one.shopId, two.shopId, "main"]).size).toBe(3);
      await shopDb(one.shopId).category.create({ data: { name: "Mine" } });
      expect(await shopDb(two.shopId).category.count({ where: { name: "Mine" } })).toBe(0);
      expect((await listAccounts()).shops.map((shop) => shop.id)).toEqual(expect.arrayContaining(["main", one.shopId, two.shopId]));

      expect(one.shopId && (await shopDb(one.shopId).storeSettings.findFirstOrThrow()).businessType).toBe("MART");
      await updateAccount(boss.id, one.id, { businessType: "KITCHEN" });
      const types = new Map((await listAccounts()).accounts.map((account) => [account.id, account.businessType]));
      expect([types.get(one.id), types.get(two.id)]).toEqual(["KITCHEN", "MART"]);

      const { user } = await updateAccount(boss.id, two.id, { shopId: one.shopId });
      expect(user).toMatchObject({ shopId: one.shopId, sessionVersion: two.sessionVersion + 1 });
      await expect(createAccount({ ...input("three", "new"), email: one.email })).rejects.toMatchObject({ status: 409 });
      await expect(createAccount(input("four", (await demo()).shopId))).rejects.toMatchObject({ status: 404 });
      await expect(updateAccount(boss.id, (await demo()).id, { shopId: "main" })).rejects.toMatchObject({ status: 409 });
    } finally {
      for (const shopId of [one.shopId, two.shopId]) {
        await prisma.category.deleteMany({ where: { shopId } });
        await prisma.expenseCategory.deleteMany({ where: { shopId } });
        await prisma.storeSettings.deleteMany({ where: { shopId } });
      }
    }
  });

  it("can never lock out or delete the super admin", async () => {
    const boss = await staff({ isSuperAdmin: true });
    await expect(updateAccount(boss.id, boss.id, { isActive: false })).rejects.toMatchObject({ status: 409 });
    await expect(updateAccount(boss.id, boss.id, { role: "CASHIER" })).rejects.toMatchObject({ status: 409 });
    await expect(deleteAccount("someone", boss.id)).rejects.toMatchObject({ status: 409 });
  });

  it("deletes an unused account, but only switches off one with sales", async () => {
    const [boss, unused, seller] = [await staff({ isSuperAdmin: true }), await staff(), await staff()];
    await prisma.order.create({
      data: { orderNumber: `T-${randomUUID()}`, userId: seller.id, subtotal: "1", tax: "0", total: "1", paymentMethod: "CASH" },
    });
    expect(await deleteAccount(boss.id, unused.id)).toBe("deleted");
    expect(await deleteAccount(boss.id, seller.id)).toBe("switched_off");
    expect(await prisma.user.findUnique({ where: { id: seller.id } })).toMatchObject({ isActive: false });
    expect(await prisma.order.count({ where: { userId: seller.id } })).toBe(1);
  });

  it("sends a message to one user only and lists demo users apart", async () => {
    const [boss, one, two] = [await staff({ isSuperAdmin: true }), await demo(), await demo()];
    await sendMessage(boss.id, { userId: one.id, message: "Hello" });
    expect(await prisma.userMessage.count({ where: { userId: one.id } })).toBe(1);
    expect(await prisma.userMessage.count({ where: { userId: two.id } })).toBe(0);
    const overview = await listAccounts();
    expect(overview.demos.map((user) => user.id)).toEqual(expect.arrayContaining([one.id, two.id]));
    expect(overview.accounts.some((user) => user.isDemo)).toBe(false);
    expect(JSON.stringify(overview)).not.toContain("passwordHash");
  });
});
