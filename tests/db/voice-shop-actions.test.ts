import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { shopDb } from "../../src/lib/shop-db";
import { voiceConfirmInputSchema } from "../../src/lib/validation";
import type { VoiceAnswer, VoiceForm } from "../../src/lib/voice-form";
import { deleteDemo, startDemo, switchDemo } from "../../src/server/demo-service";
import { lossesBetween } from "../../src/server/services/losses";
import { dishCost, recipeInclude } from "../../src/server/services/material-service";
import { setShopType } from "../../src/server/shop-service";
import { confirmVoiceDraft, createVoiceCommand, getVoiceProductNames, undoVoiceDraft } from "../../src/server/voice/service";

const prisma = new PrismaClient();
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";
process.env.VOICE_MAX_AMOUNT = "200000";
let userId: string;
let shopId: string;
let db: PrismaClient;

beforeEach(async () => {
  await prisma.systemSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: { demoEnabled: true } });
  const user = await startDemo(new Request("http://localhost/api/auth/demo", { method: "POST" }), "KITCHEN");
  [userId, shopId, db] = [user.id, user.shopId, shopDb(user.shopId)];
});
afterEach(() => deleteDemo(userId));
afterAll(() => prisma.$disconnect());

type Reply = {
  draftId: string | null; needs_review: boolean; nextSteps?: unknown[];
  fields: { form?: VoiceForm; answer?: VoiceAnswer; page?: string; stock?: { name: string; stock: string }[] };
};
const say = async (action: string, step: object = {}) =>
  await createVoiceCommand(userId, "ADMIN", { result: { action, confidence: 0.9, ...step } }) as unknown as Reply;
const save = (reply: Reply, form?: VoiceForm["values"]) => confirmVoiceDraft(
  userId, "ADMIN", voiceConfirmInputSchema.parse({ draftId: reply.draftId, choices: form ? { reviewed: true, form } : {} }),
);
/** A clear command: saved without showing the form. */
const run = async (action: string, step: object = {}) => {
  const reply = await say(action, step);
  expect(reply.needs_review).toBe(false);
  return { reply, saved: await save(reply) };
};
const undo = (reply: Reply) => undoVoiceDraft(userId, reply.draftId!);
const material = (name: string) => db.material.findFirstOrThrow({ where: { name, isActive: true } });
const product = (name: string) => db.product.findFirstOrThrow({ where: { name }, include: { ...recipeInclude, category: true } });
const enMessage = (result: Awaited<ReturnType<typeof save>>) => "message" in result ? result.message.en : "";

describe("voice in a cooking shop", () => {
  it("sends raw material names along with the products", async () => {
    expect(await getVoiceProductNames(userId)).toEqual(expect.arrayContaining(["Chicken", "Chicken burger"]));
  });

  it("makes a recipe from a clear command, and takes it back", async () => {
    const { reply, saved } = await run("add_recipe", {
      name: "Zinger", amount: 450, items: [{ name: "chicken", quantity: 200, unit: "gram" }, { name: "burger bun", quantity: 1 }],
    });
    const zinger = await product("Zinger");
    // 0.2 kg x 650 + 1 x 25
    expect(dishCost(zinger).toFixed(2)).toBe("155.00");
    expect(zinger).toMatchObject({ madeToOrder: true, trackStock: false });
    expect(enMessage(saved)).toContain("profit of 295.00");
    await undo(reply);
    expect(await db.product.count({ where: { name: "Zinger" } })).toBe(0);
  });

  it("asks for what was not said and adds the new raw materials", async () => {
    const before = await db.material.count();
    const reply = await say("add_recipe", { name: "Bread chicken", items: [{ name: "bread" }, { name: "chicken" }, { name: "sauce" }] });
    expect(reply.needs_review).toBe(true);
    const { values } = reply.fields.form!;
    expect(values.rows.map((row) => row.item)).toEqual(["bread", "Chicken", "sauce"]);
    // Nothing is saved without the missing amounts.
    await expect(save(reply, values)).rejects.toThrow("Fill in");
    expect(await db.material.count()).toBe(before);
    const saved = await save(reply, {
      fields: { ...values.fields, price: "300" },
      rows: [
        { item: "Bread", quantity: "2", unit: "PIECE" }, { item: "Chicken", quantity: "100", unit: "GRAM" }, { item: "Sauce", quantity: "30", unit: "ML" },
      ],
    });
    expect(enMessage(saved)).toContain("New raw materials: Bread, Sauce");
    expect((await material("Sauce")).unit).toBe("LITER");
    expect((await product("Bread chicken")).recipe).toHaveLength(3);
    await undo(reply);
    expect(await db.material.count()).toBe(before);
  });

  it("changes one ingredient of an existing recipe and restores it", async () => {
    const reply = await say("add_recipe", { name: "Chicken burger", items: [{ name: "Chicken", quantity: 300, unit: "gram" }] });
    expect(reply.needs_review).toBe(true);
    const { values } = reply.fields.form!;
    expect(values.rows).toHaveLength(3);
    await save(reply, values);
    const chicken = async () => Number((await product("Chicken burger")).recipe.find((item) => item.material.name === "Chicken")!.quantity);
    expect(await chicken()).toBe(0.3);
    await undo(reply);
    expect(await chicken()).toBe(0.15);
    expect(Number((await product("Chicken burger")).price)).toBeGreaterThan(0);
  });

  it("buys raw materials with their price, also when only stock is mentioned", async () => {
    const { reply } = await run("buy", { items: [{ name: "chicken", quantity: 10, unit: "kg", total: 8500 }, { name: "burger bun", quantity: 100, price: 30 }] });
    const chicken = await material("Chicken");
    expect([chicken.stock, chicken.averageCost, chicken.lastCost].map(Number)).toEqual([20, 750, 850]);
    expect(Number((await material("Burger bun")).lastCost)).toBe(30);
    await undo(reply);
    expect([(await material("Chicken")).stock, (await material("Chicken")).averageCost].map(Number)).toEqual([10, 650]);

    const asked = await say("add_stock", { items: [{ name: "chicken", quantity: 5, unit: "kg" }] });
    expect(asked.needs_review).toBe(true);
    expect(asked.fields.form!.title.en).toBe("How much did you pay?");
    await expect(save(asked)).rejects.toThrow();
  });

  it("splits a command about raw materials and ready goods", async () => {
    const reply = await say("add_stock", { items: [{ name: "chicken", quantity: 5, unit: "kg" }, { name: "cocola", quantity: 6 }] });
    expect(reply.fields.form!.values.rows).toHaveLength(1);
    const cola = await createVoiceCommand(userId, "ADMIN", { result: reply.nextSteps![0] }) as unknown as Reply;
    const before = Number((await product("Cocola")).stock);
    await save(cola);
    expect(Number((await product("Cocola")).stock)).toBe(before + 6);
  });

  it("writes down waste as a loss, and a count, with undo", async () => {
    const { reply, saved } = await run("remove_stock", { kind: "DAMAGED", items: [{ name: "chicken", quantity: 500, unit: "gram" }] });
    expect(enMessage(saved)).toContain("a loss of 325.00");
    const from = new Date(Date.now() - 60_000);
    expect((await lossesBetween(db, from, new Date())).total.toFixed(2)).toBe("325.00");
    await undo(reply);
    expect(Number((await material("Chicken")).stock)).toBe(10);

    const counted = await run("set_stock", { items: [{ name: "chicken", quantity: 8, unit: "kg" }, { name: "cocola", quantity: 50 }] });
    expect(Number((await material("Chicken")).stock)).toBe(8);
    expect(Number((await product("Cocola")).stock)).toBe(50);
    await undo(counted.reply);
    expect(Number((await material("Chicken")).stock)).toBe(10);
    expect(Number((await product("Cocola")).stock)).toBe(60);
  });

  it("answers about raw materials, recipes, prices and profit", async () => {
    expect((await say("check_stock", { items: [{ name: "chicken" }] })).fields.stock).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Chicken", stock: "10" })]),
    );
    expect((await say("report", { kind: "recipe", name: "chicken burger" })).fields.answer!.spoken.en).toContain("costs 138.10");
    expect((await say("report", { kind: "prices", name: "chicken" })).fields.answer!.spoken.en).toContain("650.00 per kg");
    await run("add_bill", { items: [{ name: "chicken burger", quantity: 2 }] });
    const profit = (await say("report", { kind: "profit", date: "today" })).fields.answer!;
    expect(profit.rows.find((entry) => entry.label.en === "Cost of what was sold")?.value).toBe("276.20");
    expect((await say("report", { kind: "profit", name: "chicken burger", date: "month" })).fields.answer!.spoken.en).toContain("2 Chicken burger sold");
    for (const kind of ["sales", "top_products", "expenses", "purchases", "low_stock", "suppliers", "customers"]) {
      expect((await say("report", { kind, date: "week" })).fields.answer!.spoken.ur).toBeTruthy();
    }
  });

  it("opens pages, and explains cooking pages to a mart", async () => {
    expect((await say("open_page", { name: "recipes page" })).fields.page).toBe("Recipes");
    expect((await say("open_page", { name: "Dashboard" })).fields.page).toBe("Dashboard");
    await expect(say("open_page", { name: "xyzzy" })).rejects.toThrow("Which page");
    await switchDemo({ id: userId, shopId }, "MART");
    await expect(say("open_page", { name: "Recipes" })).rejects.toThrow("cooking shops");
    await expect(say("add_recipe", { name: "Zinger" })).rejects.toThrow("set up as a mart");
  });
});

describe("voice in a mart", () => {
  beforeEach(() => switchDemo({ id: userId, shopId }, "MART"));

  it("buys goods from a supplier, on credit, pays part of it and undoes it all", async () => {
    const before = await product("Cocola");
    const added = await run("add_supplier", { name: "Ali Traders", value: "03001234567" });
    const bought = await run("buy", { name: "ali traders", payment: "credit", items: [{ name: "cocola", quantity: 24, total: 2400 }] });
    const supplier = async () => db.supplier.findFirstOrThrow({ where: { name: "Ali Traders" } });
    expect(await supplier()).toMatchObject({ phone: "03001234567" });
    expect(Number((await supplier()).balanceOwed)).toBe(2400);
    expect(Number((await product("Cocola")).stock)).toBe(Number(before.stock) + 24);
    await expect((async () => save(await say("pay_supplier", { name: "ali traders", amount: 5000 })))()).rejects.toThrow("only 2400.00");
    const paid = await run("pay_supplier", { name: "ali traders", amount: 1000 });
    expect(enMessage(paid.saved)).toContain("still owe 1400.00");
    expect((await say("report", { kind: "suppliers", name: "ali traders" })).fields.answer!.spoken.en).toBe("You owe Ali Traders 1400.00.");
    await undo(paid.reply);
    await undo(bought.reply);
    expect(Number((await supplier()).balanceOwed)).toBe(0);
    const after = await product("Cocola");
    expect([after.stock, after.costPrice].map(Number)).toEqual([before.stock, before.costPrice].map(Number));
    await undo(added.reply);
    expect(await db.supplier.count({ where: { name: "Ali Traders" } })).toBe(0);
  });

  it("buys for cash without a supplier, but never an unknown product", async () => {
    const { reply, saved } = await run("buy", { items: [{ name: "cocola", quantity: 2, unit: "dozen", price: 100 }] });
    expect(saved).toMatchObject({ canUndo: true });
    expect(await db.purchase.findFirstOrThrow({ include: { supplier: true } })).toMatchObject({
      status: "RECEIVED", paymentStatus: "PAID", supplier: { name: "Cash purchase" },
    });
    await undo(reply);
    expect(await db.purchase.count()).toBe(0);
    await expect(say("buy", { items: [{ name: "helicopter", quantity: 2, total: 100 }] })).rejects.toThrow('no product called "helicopter"');
  });

  it("sells with a discount, by card, and refunds only after asking", async () => {
    await db.storeSettings.updateMany({ data: { taxRate: 0 } });
    const { price } = await product("Cocola");
    await run("add_bill", { items: [{ name: "cocola", quantity: 2 }], discount: "10%", payment: "card" });
    const order = await db.order.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
    expect(order.total.toFixed(2)).toBe(price.mul(2).mul("0.9").toFixed(2));
    expect(order.paymentMethod).toBe("CARD");
    const reply = await say("refund_bill");
    expect(reply.needs_review).toBe(true);
    await expect(save(reply)).rejects.toThrow("Review");
    expect(await save(reply, reply.fields.form!.values)).toMatchObject({ canUndo: false });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("REFUNDED");
    await expect(undo(reply)).rejects.toThrow("cannot be undone");
  });

  it("counts damaged goods as a loss until it is undone", async () => {
    await db.product.updateMany({ where: { name: "Cocola" }, data: { costPrice: "80" } });
    const { reply } = await run("remove_stock", { kind: "DAMAGED", items: [{ name: "cocola", quantity: 3 }] });
    const from = new Date(Date.now() - 60_000);
    expect((await lossesBetween(db, from, new Date())).total.toFixed(2)).toBe("240.00");
    await undo(reply);
    expect((await lossesBetween(db, from, new Date())).total.toFixed(2)).toBe("0.00");
  });

  it("changes records and settings, and restores them", async () => {
    const cases: [object, () => Promise<unknown>, unknown][] = [
      [{ kind: "product", name: "cocola", field: "cost_price", value: "95" }, async () => Number((await product("Cocola")).costPrice), 95],
      [{ kind: "product", name: "cocola", field: "low_stock", value: "12" }, async () => Number((await product("Cocola")).reorderLevel), 12],
      [{ kind: "shop", name: "shop", field: "name", value: "Ahmad Mart" }, async () => (await db.storeSettings.findFirstOrThrow()).businessName, "Ahmad Mart"],
      [{ kind: "shop", field: "tax", value: "5%" }, async () => Number((await db.storeSettings.findFirstOrThrow()).taxRate), 5],
      [{ kind: "shop", field: "currency", value: "dollar" }, async () => (await db.storeSettings.findFirstOrThrow()).currency, "USD"],
    ];
    for (const [step, read, expected] of cases) {
      const before = await read();
      const { reply } = await run("change", step);
      expect(await read()).toEqual(expected);
      await undo(reply);
      expect(await read()).toEqual(before);
    }
    const { reply } = await run("change", { kind: "product", name: "cocola", field: "cost_price", value: "95" });
    await db.product.updateMany({ where: { name: "Cocola" }, data: { costPrice: "96" } });
    await expect(undo(reply)).rejects.toThrow("changed again");
    expect(Number((await product("Cocola")).costPrice)).toBe(96);
  });

  it("deletes only after asking, and keeps what has history", async () => {
    await run("add_category", { name: "Toys" });
    const reply = await say("delete", { kind: "category", name: "toys" });
    expect(reply.needs_review).toBe(true);
    await save(reply, reply.fields.form!.values);
    expect(await db.category.count({ where: { name: "Toys" } })).toBe(0);
    await run("add_bill", { items: [{ name: "cocola", quantity: 1 }] });
    const cola = await say("delete", { kind: "product", name: "cocola" });
    await expect(save(cola, cola.fields.form!.values)).rejects.toThrow("history");
    await expect(say("delete", { kind: "supplier", name: "nobody" })).rejects.toThrow("no supplier");
  });

  it("receives goods that were on the way", async () => {
    const { id: supplierId } = await db.supplier.create({ data: { name: "Metro", balanceOwed: 500 } });
    const cola = await product("Cocola");
    await db.purchase.create({ data: {
      supplierId, invoiceNumber: "M-1", subtotal: 500, total: 500, items: { create: [{ productId: cola.id, quantity: 5, costPrice: 100 }] },
    } });
    const { reply } = await run("receive_purchase", { name: "metro" });
    expect(Number((await product("Cocola")).stock)).toBe(Number(cola.stock) + 5);
    await undo(reply);
    expect(Number((await product("Cocola")).stock)).toBe(Number(cola.stock));
    expect((await db.purchase.findFirstOrThrow()).status).toBe("PENDING");
  });

  it("keeps cashiers and switched-off parts out", async () => {
    const as = (role: "ADMIN" | "CASHIER", action: string, step: object = {}) =>
      createVoiceCommand(userId, role, { result: { action, ...step } });
    await prisma.user.update({ where: { id: userId }, data: { role: "CASHIER" } });
    for (const action of ["buy", "refund_bill", "delete", "change", "pay_supplier", "add_supplier"]) {
      await expect(as("CASHIER", action, { name: "cocola", items: [{ name: "cocola", quantity: 1, total: 5 }] })).rejects.toThrow("Your role");
    }
    await expect(as("CASHIER", "report", { kind: "profit" })).rejects.toThrow("Your role");
    expect(await as("CASHIER", "report", { kind: "sales" })).toMatchObject({ action: "daily_summary" });
    await prisma.user.update({ where: { id: userId }, data: { role: "ADMIN", features: "Sales,Voice" } });
    await expect(as("ADMIN", "change", { kind: "shop", field: "tax", value: "0" })).rejects.toThrow("Your role");
    await expect(as("ADMIN", "report", { kind: "profit" })).rejects.toThrow("Your role");
  });
});

describe("voice in a shop that learns the average use", () => {
  beforeEach(() => setShopType(shopId, "KITCHEN", "AVERAGE"));

  it("saves a recipe without amounts, learns them when something is finished, and takes both back", async () => {
    const recipe = await say("add_recipe", { name: "Zinger", amount: 450, items: [{ name: "Cooking oil" }, { name: "Potato" }] });
    expect(recipe.needs_review).toBe(false);
    const saved = await save(recipe);
    expect(enMessage(saved)).toContain("I will work out how much goes in");
    await db.recipeItem.deleteMany({ where: { product: { name: "Fries" } } });
    expect((await say("report", { kind: "recipe", name: "Zinger" })).fields.answer!.spoken.en).toContain("not known yet");

    await run("add_bill", { items: [{ name: "Zinger", quantity: 40 }] });
    expect((await say("report", { kind: "profit" })).fields.answer!.spoken.en).toContain("is not in it yet");
    const finished = await run("set_stock", { items: [{ name: "potato", quantity: 0 }] });
    expect(enMessage(finished.saved)).toBe("Potato: 20 kg used for 40 sold, 0 kg left. The average is updated.");
    const potato = async () => (await product("Zinger")).recipe.find((item) => item.material.name === "Potato")!.quantity.toNumber();
    expect(await potato()).toBe(0.5);

    await undo(finished.reply);
    expect(await potato()).toBe(0);
    expect((await material("Potato")).stock.toNumber()).toBe(20);
  });

  it("keeps typed amounts and shares when a recipe change is undone", async () => {
    const reply = await say("add_recipe", { name: "Chicken burger", items: [{ name: "potato" }] });
    expect(reply.fields.form!.values.rows.map((row) => row.quantity)).toEqual(["0.15", "1", "0.03", ""]);
    await save(reply, reply.fields.form!.values);
    expect((await product("Chicken burger")).recipe).toHaveLength(4);
    await undo(reply);
    const { recipe } = await product("Chicken burger");
    expect(recipe.map((item) => item.typedQuantity?.toString())).toEqual(["0.15", "1", "0.03"]);
  });
});
