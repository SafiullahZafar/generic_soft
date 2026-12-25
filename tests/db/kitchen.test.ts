import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { shopDb } from "../../src/lib/shop-db";
import { dishInput, materialBuyInput, materialEntryInput, saleInput } from "../../src/lib/validation";
import { deleteDemo, startDemo, switchDemo } from "../../src/server/demo-service";
import { lossesBetween } from "../../src/server/services/losses";
import {
  adjustMaterial, buyMaterials, dishCost, portionsLeft, recipeInclude, removeMaterial, removeMaterialEntry, returnMaterials, saveDish,
} from "../../src/server/services/material-service";
import { createOrder } from "../../src/server/services/order-service";

const prisma = new PrismaClient();
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";
let userId: string;
let shopId: string;
let db: PrismaClient;

beforeEach(async () => {
  await prisma.systemSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: { demoEnabled: true } });
  const user = await startDemo(new Request("http://localhost/api/auth/demo", { method: "POST" }), "KITCHEN");
  [userId, shopId, db] = [user.id, user.shopId, shopDb(user.shopId)];
});
afterEach(async () => {
  await deleteDemo(userId);
  expect(await prisma.material.count({ where: { shopId } })).toBe(0);
  expect(await prisma.materialEntry.count({ where: { shopId } })).toBe(0);
});
afterAll(() => prisma.$disconnect());

const material = (name: string) => db.material.findFirstOrThrow({ where: { name } });
const dish = (name: string) => db.product.findFirstOrThrow({ where: { name }, include: recipeInclude });
const cost = async (name: string) => dishCost(await dish(name)).toFixed(2);
const buy = async (name: string, quantity: string, total: string, date = new Date()) => {
  const { id } = await material(name);
  await db.$transaction((transaction) => buyMaterials(transaction, materialBuyInput.parse({ date, items: [{ materialId: id, quantity, total }] }), userId));
};
const sell = async (items: [string, number][]) => {
  const sold = await Promise.all(items.map(async ([name, quantity]) => ({ productId: (await dish(name)).id, quantity })));
  return db.$transaction((transaction) => createOrder(transaction, saleInput.parse({ items: sold, paymentMethod: "CASH" }), userId));
};

describe("kitchen", () => {
  it("costs a dish from its recipe, also when the recipe makes several", async () => {
    // 0.15 kg x 650 + 1 bun x 25 + 0.03 l x 520
    expect(await cost("Chicken burger")).toBe("138.10");
    // (1 kg x 80 + 0.2 l x 520) for 4
    expect(await cost("Fries")).toBe("46.00");
    // 10 kg of chicken is enough for 66 burgers, less than the 100 buns.
    expect(portionsLeft(await dish("Chicken burger")).toNumber()).toBe(66);
  });

  it("blends each new price into the cost and keeps every price", async () => {
    await buy("Chicken", "10", "8500");
    const chicken = await material("Chicken");
    expect([chicken.stock, chicken.averageCost, chicken.lastCost, chicken.previousCost].map(Number)).toEqual([20, 750, 850, 650]);
    expect(await cost("Chicken burger")).toBe("153.10");
    // Entered later for an earlier day: it counts, but is not the last price.
    await buy("Chicken", "1", "100", new Date("2020-01-01"));
    expect(Number((await material("Chicken")).lastCost)).toBe(850);
    expect(await db.materialEntry.count({ where: { materialId: chicken.id, type: "BUY" } })).toBe(3);
  });

  it("takes back a wrongly entered price", async () => {
    await buy("Chicken", "10", "85000");
    const wrong = await db.materialEntry.findFirstOrThrow({ where: { type: "BUY" }, orderBy: { id: "desc" } });
    await db.$transaction((transaction) => removeMaterialEntry(transaction, wrong.materialId, wrong.id));
    const chicken = await material("Chicken");
    expect([chicken.stock, chicken.averageCost, chicken.lastCost, chicken.previousCost].map(Number)).toEqual([10, 650, 650, 0]);
  });

  it("uses up the materials of a sale and keeps the cost of that day", async () => {
    const order = await sell([["Chicken burger", 2], ["Fries", 1], ["Cocola", 1]]);
    expect(Number((await material("Chicken")).stock)).toBe(9.7);
    expect(Number((await material("Burger bun")).stock)).toBe(98);
    // Oil is in both: 2 x 0.03 + 0.05
    expect(Number((await material("Cooking oil")).stock)).toBe(9.89);
    expect(Number((await dish("Cocola")).stock)).toBe(59);
    await buy("Chicken", "10", "20000");
    const items = await prisma.orderItem.findMany({ where: { orderId: order.id }, orderBy: { id: "asc" } });
    const burger = items.find((item) => item.productName === "Chicken burger");
    expect(burger).toMatchObject({ madeToOrder: true });
    expect(Number(burger?.costPrice)).toBe(138.1);

    const before = Number((await material("Burger bun")).stock);
    await db.$transaction((transaction) => returnMaterials(transaction, order.id, userId, "Deleted"));
    expect(Number((await material("Burger bun")).stock)).toBe(before + 2);
  });

  it("still sells when the counted stock has run out, and starts again at the new price", async () => {
    await sell([["Chicken burger", 70]]);
    expect(Number((await material("Chicken")).stock)).toBe(-0.5);
    expect(portionsLeft(await dish("Chicken burger")).toNumber()).toBe(0);
    await buy("Chicken", "10", "9000");
    const chicken = await material("Chicken");
    expect([chicken.stock, chicken.averageCost].map(Number)).toEqual([9.5, 900]);
  });

  it("counts waste and missing stock as a loss", async () => {
    const { id } = await material("Chicken");
    const adjust = (input: object) => db.$transaction((transaction) => adjustMaterial(transaction, id, materialEntryInput.parse(input), userId));
    await adjust({ type: "WASTE", quantity: "1" });
    await adjust({ type: "COUNT", quantity: "8.5" });
    expect(Number((await material("Chicken")).stock)).toBe(8.5);
    const losses = await lossesBetween(db, new Date(Date.now() - 60_000), new Date(Date.now() + 60_000));
    expect(losses.total.toNumber()).toBe(975);
  });

  it("keeps a material that a recipe needs, and refuses one from another shop", async () => {
    const { id } = await material("Chicken");
    await expect(db.$transaction((transaction) => removeMaterial(transaction, id))).rejects.toThrow("Chicken burger");
    const other = await prisma.material.create({ data: { name: "Foreign", shopId: "main" } });
    try {
      const input = dishInput.parse({ name: "X", category: "General", price: "10", makes: "1", ingredients: [{ materialId: other.id, quantity: "1" }] });
      await expect(db.$transaction((transaction) => saveDish(transaction, input))).rejects.toMatchObject({ status: 422 });
    } finally {
      await prisma.material.delete({ where: { id: other.id } });
    }
  });

  it("replaces a recipe, and turns a ready product into a dish only once its stock is 0", async () => {
    const [{ id: materialId }, fries, cola] = [await material("Potato"), await dish("Fries"), await dish("Cocola")];
    const input = dishInput.parse({ name: "Fries", category: "General", price: "200", makes: "1", ingredients: [{ materialId, quantity: "0.5" }] });
    await db.$transaction((transaction) => saveDish(transaction, input, fries.id));
    expect(await cost("Fries")).toBe("40.00");
    await expect(db.$transaction((transaction) => saveDish(transaction, input, cola.id))).rejects.toThrow("ready stock");
  });

  it("switches a demo between mart and cooking without losing or repeating anything", async () => {
    await switchDemo({ id: userId, shopId }, "MART");
    expect(await db.storeSettings.findFirst()).toMatchObject({ businessType: "MART" });
    expect(await db.product.count()).toBe(7);
    await switchDemo({ id: userId, shopId }, "KITCHEN");
    expect(await db.product.count()).toBe(7);
    expect(await db.material.count()).toBe(4);
  });
});
