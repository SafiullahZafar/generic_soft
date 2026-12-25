import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { shopDb } from "../../src/lib/shop-db";
import { dishInput, materialBuyInput, materialEntryInput, materialInput, saleInput } from "../../src/lib/validation";
import { deleteDemo, startDemo } from "../../src/server/demo-service";
import {
  adjustMaterial, buyMaterials, createMaterial, dishCost, isLearning, recipeInclude, removeMaterialEntry, returnMaterials, saveDish,
} from "../../src/server/services/material-service";
import { createOrder, refundOrder } from "../../src/server/services/order-service";
import { buildReport } from "../../src/server/services/report-service";
import { setShopType, shopType } from "../../src/server/shop-service";

const prisma = new PrismaClient();
process.env.AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";
let userId: string;
let shopId: string;
let db: PrismaClient;
let beef: number;

beforeEach(async () => {
  await prisma.systemSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: { demoEnabled: true } });
  const user = await startDemo(new Request("http://localhost/api/auth/demo", { method: "POST" }), "KITCHEN");
  [userId, shopId, db] = [user.id, user.shopId, shopDb(user.shopId)];
  await setShopType(shopId, "KITCHEN", "AVERAGE");
  beef = (await db.$transaction((t) => createMaterial(t, materialInput.parse({ name: "Beef", unit: "KG", quantity: 10, total: 10000 }), userId))).id;
});
afterEach(async () => {
  await deleteDemo(userId);
  expect(await prisma.materialUse.count()).toBe(0);
});
afterAll(() => prisma.$disconnect());

const addDish = (name: string, share?: number, quantity?: number) => db.$transaction((t) => saveDish(t, dishInput.parse({
  name, category: "Food", price: 500, makes: 1, ingredients: [{ materialId: beef, share, quantity }],
})));
const dish = (name: string) => db.product.findFirstOrThrow({ where: { name }, include: recipeInclude });
const amountOf = async (name: string, material = "Beef") => (await dish(name)).recipe.find((item) => item.material.name === material)!.quantity.toNumber();
const sell = async (name: string, quantity: number) => {
  const { id } = await dish(name);
  return db.$transaction((t) => createOrder(t, saleInput.parse({ items: [{ productId: id, quantity }], paymentMethod: "CASH" }), userId));
};
const finish = (left = 0, id = beef) => db.$transaction((t) => adjustMaterial(t, id, materialEntryInput.parse({ type: "COUNT", quantity: left }), userId));
const waste = (quantity: number) => db.$transaction((t) => adjustMaterial(t, beef, materialEntryInput.parse({ type: "WASTE", quantity }), userId));
const buy = (quantity: number, total: number) => db.$transaction((t) =>
  buyMaterials(t, materialBuyInput.parse({ date: new Date(), items: [{ materialId: beef, quantity, total }] }), userId));
const stock = async () => (await db.material.findUniqueOrThrow({ where: { id: beef } })).stock.toNumber();
const report = async () => buildReport(db, new Date(Date.now() - 3_600_000), new Date(Date.now() + 60_000), "UTC");

describe("average use", () => {
  it("learns from the first finish, then takes the stock down and costs the dish by itself", async () => {
    await addDish("Beef burger");
    expect(isLearning(await dish("Beef burger"))).toBe(true);
    await sell("Beef burger", 50);
    expect(await stock()).toBe(10);
    expect((await report()).learning).toContain("Beef");

    const done = await finish();
    expect(done?.use?.used.toNumber()).toBe(10);
    expect(done?.use?.sold.toNumber()).toBe(50);
    expect(await stock()).toBe(0);
    expect(await amountOf("Beef burger")).toBe(0.2);
    expect(dishCost(await dish("Beef burger")).toFixed(2)).toBe("200.00");

    await buy(5, 6000);
    const order = await sell("Beef burger", 10);
    expect(order.items[0].costPrice?.toFixed(2)).toBe("240.00");
    expect(await stock()).toBe(3);
  });

  it("averages all finished periods by how much was used in them", async () => {
    await addDish("Beef burger");
    await sell("Beef burger", 50);
    await finish(); // 200 g each
    await buy(3, 3000);
    await sell("Beef burger", 10); // 300 g each
    await finish();
    expect(await amountOf("Beef burger")).toBeCloseTo(13 / 60, 7);
  });

  it("looks back three months, but never at fewer than three periods", async () => {
    await addDish("Beef burger");
    for (const sold of [10, 20, 40, 50]) {
      await sell("Beef burger", sold);
      await finish();
      await buy(10, 10000);
    }
    const periods = await db.materialEntry.findMany({ where: { materialId: beef, type: "USED" }, orderBy: { id: "asc" } });
    for (const { id } of periods) await db.materialEntry.update({ where: { id }, data: { createdAt: new Date(Date.now() - 200 * 86_400_000) } });
    await addDish("Beef roll");
    // 30 kg for 20 + 40 + 50; the oldest is left out.
    expect(await amountOf("Beef roll")).toBeCloseTo(30 / 110, 7);
  });

  it("splits a shared material by how much each dish takes", async () => {
    await addDish("Beef burger");
    await addDish("Family burger", 2);
    await sell("Beef burger", 20);
    await sell("Family burger", 15);
    await finish();
    expect(await amountOf("Beef burger")).toBe(0.2);
    expect(await amountOf("Family burger")).toBe(0.4);
    // Changing the share later works the same periods out again.
    const { id } = await dish("Family burger");
    await db.$transaction((t) => saveDish(t, dishInput.parse({ name: "Family burger", category: "Food", price: 500, makes: 1, ingredients: [{ materialId: beef, share: 4 }] }), id));
    expect(await amountOf("Beef burger")).toBe(0.125);
    expect(await amountOf("Family burger")).toBe(0.5);
  });

  it("counts what is left, waste and refunds the right way", async () => {
    await addDish("Beef burger");
    const order = await sell("Beef burger", 30);
    await db.$transaction((t) => refundOrder(t, order.id, userId));
    await waste(1);
    const done = await finish(3);
    expect(done?.use?.used.toNumber()).toBe(6);
    expect(await amountOf("Beef burger")).toBe(0.2);
    expect(await stock()).toBe(3);
    // Only the thrown away kilo is a loss, not the six that were cooked.
    expect((await report()).summary.waste).toBe("1000.00");
  });

  it("puts the learned cost on the dishes sold in that time, not on the day it finished", async () => {
    await addDish("Beef burger");
    const first = await sell("Beef burger", 40);
    await db.order.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    await db.materialEntry.updateMany({ where: { materialId: beef, type: "BUY" }, data: { createdAt: new Date(Date.now() - 4 * 86_400_000) } });
    await sell("Beef burger", 10);
    expect((await report()).summary.costOfGoods).toBe("0.00");
    await finish();
    const today = await report();
    expect(today.summary.costOfGoods).toBe("2000.00");
    expect(today.products.find((row) => row.name === "Beef burger")?.costOfGoods).toBe("2000.00");
    const all = await buildReport(db, new Date(Date.now() - 5 * 86_400_000), new Date(), "UTC");
    expect(all.summary.costOfGoods).toBe("10000.00");
    expect(all.summary.waste).toBe("0.00");
  });

  it("closes the old stock itself when more is bought after it should have run out", async () => {
    await addDish("Beef burger");
    await sell("Beef burger", 50);
    await finish();
    await buy(10, 10000);
    await sell("Beef burger", 60); // lasted longer than the average
    expect(await stock()).toBe(-2);
    await buy(10, 10000);
    expect(await stock()).toBe(10);
    expect(await amountOf("Beef burger")).toBeCloseTo(20 / 110, 7);
    expect((await report()).summary.costOfGoods).toBe("20000.00");
  });

  it("takes a wrong finish back, and protects what it was worked out from", async () => {
    await addDish("Beef burger");
    await sell("Beef burger", 50);
    const done = await finish();
    const bought = await db.materialEntry.findFirstOrThrow({ where: { materialId: beef, type: "BUY" } });
    const remove = (id: number) => db.$transaction((t) => removeMaterialEntry(t, beef, id));
    await expect(remove(bought.id)).rejects.toThrow(/already counted/);
    await remove(done!.entryId);
    expect(await stock()).toBe(10);
    expect(isLearning(await dish("Beef burger"))).toBe(true);
    await expect(finish(12)).rejects.toThrow(/no more Beef/);
  });

  it("does not put back materials of an order from before the count", async () => {
    await addDish("Beef burger", undefined, 0.2);
    const order = await sell("Beef burger", 10);
    expect(await stock()).toBe(8);
    await finish(5);
    await db.$transaction((t) => returnMaterials(t, order.id, userId, "Deleted"));
    expect(await stock()).toBe(5);
  });

  it("returns to the typed amounts when the super admin switches back", async () => {
    expect(await amountOf("Chicken burger", "Chicken")).toBe(0.15);
    const chicken = (await db.material.findFirstOrThrow({ where: { name: "Chicken" } })).id;
    await sell("Chicken burger", 50);
    await finish(0, chicken);
    expect(await amountOf("Chicken burger", "Chicken")).toBe(0.2);
    // 20 kg of potato for 40 fries is half a kilo each, so 2 kg for a recipe that makes four.
    await sell("Fries", 40);
    await finish(0, (await db.material.findFirstOrThrow({ where: { name: "Potato" } })).id);
    expect(await amountOf("Fries", "Potato")).toBe(2);
    await addDish("Beef burger");
    await sell("Beef burger", 50);
    await finish();
    await setShopType(shopId, "KITCHEN", "EXACT");
    expect(await amountOf("Chicken burger", "Chicken")).toBe(0.15);
    expect(await amountOf("Beef burger")).toBe(0.2);
    await setShopType(shopId, undefined, "AVERAGE");
    expect(await amountOf("Chicken burger", "Chicken")).toBe(0.2);
    expect(await shopType(shopId)).toEqual({ businessType: "KITCHEN", recipeMode: "AVERAGE" });
  });

  it("still asks for amounts in an exact shop", async () => {
    await setShopType(shopId, "KITCHEN", "EXACT");
    await expect(addDish("Beef burger")).rejects.toThrow("Enter how much Beef goes in.");
  });

  it("counts something used up without a sale as a loss", async () => {
    await addDish("Beef burger");
    await finish();
    expect(isLearning(await dish("Beef burger"))).toBe(true);
    expect((await report()).summary.waste).toBe("10000.00");
  });
});
