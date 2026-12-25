import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { voiceBrainResponseSchema, voiceConfirmInputSchema } from "../../src/lib/validation";
import { createVoiceCommand, confirmVoiceDraft, getVoiceProductNames, undoVoiceDraft } from "../../src/server/voice/service";
import { understandAudio, understandText } from "../../src/server/voice/gateway";

const prisma = new PrismaClient();
type BrainPayload = {
  provider: string;
  result: {
    action: "add_bill" | "add_expense" | "add_credit" | "receive_payment" | "add_customer" | "add_product" | "add_stock" | "remove_stock" | "update_price" | "check_stock" | "print_bill" | "unknown" | "check_balance" | "daily_summary";
    amount?: string | null;
    customer?: string | null;
    items?: { name: string; quantity: string | null; unit: string | null; price?: string | null; cost_price?: string | null }[];
    note?: string | null;
    date?: string | null;
    confidence?: number;
    needs_review?: boolean;
    confirm_text?: string;
  };
};
type Fixture = {
  userId: string;
  otherUserId: string;
  productId: number;
  productCategoryId: number;
  categoryId: number;
  categoryName: string;
  customerId: string;
  quickSaleId: number;
  draftIds: string[];
  extraCustomerIds: string[];
};

let server: Server;
let serviceUrl = "";
let brainResponse: unknown;
let requestHeaders: Record<string, string | string[] | undefined> = {};
let requestBody = "";
let serverClosed = false;
const fixtures: Fixture[] = [];

function responseFor(
  action: BrainPayload["result"]["action"],
  fields: Partial<BrainPayload["result"]> = {},
): BrainPayload {
  return {
    provider: "local-fake",
    result: {
      action,
      confidence: 0.99,
      needs_review: false,
      confirm_text: "Please review this request.",
      ...fields,
    },
  };
}

beforeAll(async () => {
  server = createServer((request, response) => {
    requestHeaders = request.headers;
    requestBody = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => { requestBody += chunk; });
    request.on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(brainResponse));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  serviceUrl = `http://127.0.0.1:${address.port}`;
  process.env.VOICE_ENABLED = "true";
  process.env.VOICE_BRAIN_URL = serviceUrl;
  process.env.VOICE_BRAIN_KEY = "local-test-key";
  process.env.VOICE_CLIENT_ID = "local-test-client";
  process.env.VOICE_MAX_AMOUNT = "200000";
  process.env.VOICE_MAX_AUDIO_BYTES = "1000000";
  process.env.VOICE_MAX_PER_MINUTE = "100";
  process.env.VOICE_MAX_PER_HOUR = "1000";
});

afterAll(async () => {
  if (!serverClosed) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await prisma.$disconnect();
});

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map(cleanupFixture));
});

async function createFixture() {
  const suffix = randomUUID();
  const [user, otherUser] = await Promise.all([
    prisma.user.create({ data: { name: "Voice test user", email: `voice-${suffix}@example.test`, passwordHash: "unused-test-hash", role: "ADMIN" } }),
    prisma.user.create({ data: { name: "Voice other user", email: `voice-other-${suffix}@example.test`, passwordHash: "unused-test-hash", role: "ADMIN" } }),
  ]);
  const category = await prisma.category.create({ data: { name: `Voice test ${suffix}` } });
  const categoryName = `Utilities ${suffix}`;
  const expenseCategory = await prisma.expenseCategory.create({ data: { name: categoryName } });
  const product = await prisma.product.create({
    data: {
      sku: `VOICE-${suffix}`,
      name: `Milk ${suffix}`,
      price: "3.00",
      costPrice: "1.00",
      stock: "10.000",
      reorderLevel: "1.000",
      unit: "PIECE",
      categoryId: category.id,
    },
  });
  const quickSale = await prisma.product.create({
    data: {
      sku: "SYSTEM-QUICK-SALE",
      name: "Quick sale",
      price: "0.01",
      costPrice: "0.00",
      stock: "0.000",
      reorderLevel: "0.000",
      unit: "PIECE",
      categoryId: category.id,
      isSystem: true,
      trackStock: false,
    },
  });
  const customer = await prisma.customer.create({ data: { name: `Customer ${suffix}` } });
  const fixture: Fixture = {
    userId: user.id,
    otherUserId: otherUser.id,
    productId: product.id,
    productCategoryId: category.id,
    categoryId: expenseCategory.id,
    categoryName,
    customerId: customer.id,
    quickSaleId: quickSale.id,
    draftIds: [],
    extraCustomerIds: [],
  };
  fixtures.push(fixture);
  return fixture;
}

async function cleanupFixture(fixture: Fixture) {
  const drafts = await prisma.voiceDraft.findMany({ where: { userId: fixture.userId }, select: { id: true } });
  const draftIds = [...new Set([...fixture.draftIds, ...drafts.map((draft) => draft.id)])];
  const createdCustomers = await prisma.customer.findMany({
    where: { voiceDraftId: { in: draftIds } },
    select: { id: true },
  });
  const customerIds = [fixture.customerId, ...fixture.extraCustomerIds, ...createdCustomers.map((customer) => customer.id)];
  const orders = await prisma.order.findMany({ where: { voiceDraftId: { in: draftIds } }, select: { id: true } });
  const orderIds = orders.map((order) => order.id);
  await prisma.$transaction(async (transaction) => {
    await transaction.ledgerEntry.deleteMany({ where: { OR: [{ customerId: { in: customerIds } }, { voiceDraftId: { in: draftIds } }] } });
    await transaction.customerPayment.deleteMany({ where: { OR: [{ customerId: { in: customerIds } }, { voiceDraftId: { in: draftIds } }] } });
    await transaction.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await transaction.stockMovement.deleteMany({ where: { OR: [{ productId: { in: [fixture.productId, fixture.quickSaleId] } }, { voiceDraftId: { in: draftIds } }] } });
    await transaction.order.deleteMany({ where: { id: { in: orderIds } } });
    await transaction.expense.deleteMany({ where: { voiceDraftId: { in: draftIds } } });
    await transaction.customerAlias.deleteMany({ where: { customerId: { in: customerIds } } });
    await transaction.customer.deleteMany({ where: { id: { in: customerIds } } });
    await transaction.voiceRequestLog.deleteMany({ where: { userId: { in: [fixture.userId, fixture.otherUserId] } } });
    await transaction.voiceDraft.deleteMany({ where: { userId: { in: [fixture.userId, fixture.otherUserId] } } });
    await transaction.productAlias.deleteMany({ where: { productId: { in: [fixture.productId, fixture.quickSaleId] } } });
    await transaction.product.deleteMany({ where: { id: { in: [fixture.productId, fixture.quickSaleId] } } });
    await transaction.expenseCategoryAlias.deleteMany({ where: { categoryId: fixture.categoryId } });
    await transaction.expenseCategory.deleteMany({ where: { id: fixture.categoryId } });
    await transaction.category.deleteMany({ where: { id: fixture.productCategoryId } });
    await transaction.user.deleteMany({ where: { id: { in: [fixture.userId, fixture.otherUserId] } } });
  });
}

async function getDraft(fixture: Fixture, payload: unknown, role: "ADMIN" | "MANAGER" | "CASHIER" = "ADMIN") {
  brainResponse = payload;
  const raw = await understandText("test request");
  expect(requestHeaders["x-internal-key"]).toBe("local-test-key");
  expect(requestHeaders["x-client-id"]).toBe("local-test-client");
  expect(requestBody).toContain('"text":"test request"');
  const parsed = voiceBrainResponseSchema.parse(raw);
  const result = await createVoiceCommand(fixture.userId, role, parsed);
  if ("draftId" in result && result.draftId) fixture.draftIds.push(result.draftId);
  return result;
}

async function confirm(fixture: Fixture, draftId: string, choices: unknown = {}) {
  return confirmVoiceDraft(
    fixture.userId,
    "ADMIN",
    voiceConfirmInputSchema.parse({ draftId, choices }),
  );
}

describe("voice gateway contract and records", () => {
  it("calls the fake service with internal headers and lets the service detect the spoken language", async () => {
    brainResponse = responseFor("daily_summary");
    const audio = new File([new Uint8Array([1, 2, 3])], "sample.webm", { type: "audio/webm" });
    await understandAudio(audio);
    expect(requestHeaders["x-internal-key"]).toBe("local-test-key");
    expect(requestHeaders["x-client-id"]).toBe("local-test-client");
    expect(requestHeaders["content-type"]).toContain("multipart/form-data");
    expect(requestBody).toContain('name="language"');
    expect(requestBody).toContain("auto");
  });

  it("creates a voice bill transactionally, snapshots a rounded override, and allows one undo", async () => {
    const fixture = await createFixture();
    const product = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const draft = await getDraft(fixture, responseFor("add_bill", {
      items: [{ name: product.name, quantity: "2", unit: "piece", price: "3.005" }],
    }));
    expect(draft.draftId).toBeTruthy();
    expect(draft.needs_review).toBe(true);
    const draftId = draft.draftId!;
    const choices = {
      reviewed: true,
      items: [{ productId: fixture.productId, quantity: "2", unit: "PIECE", unitPrice: "3.01" }],
    };
    const confirmationResults = await Promise.all([
      confirm(fixture, draftId, choices),
      confirm(fixture, draftId, choices),
    ]);
    expect(confirmationResults.map((result) => result.status).sort()).toEqual(["already_confirmed", "confirmed"]);
    const order = await prisma.order.findFirstOrThrow({ where: { voiceDraftId: draftId }, include: { items: true } });
    expect(order.total.toFixed(2)).toBe("6.50");
    expect(order.items[0].productName).toBe(product.name);
    expect(order.items[0].unitPrice.toFixed(2)).toBe("3.01");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).price.toFixed(2)).toBe("3.00");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).stock.toFixed(3)).toBe("8.000");
    expect((await confirm(fixture, draftId)).status).toBe("already_confirmed");

    await undoVoiceDraft(fixture.userId, draftId);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("VOIDED");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).stock.toFixed(3)).toBe("10.000");
    await expect(undoVoiceDraft(fixture.userId, draftId)).rejects.toMatchObject({ status: 409 });
  });

  it("uses the hidden Quick sale product for amount-only bills", async () => {
    const fixture = await createFixture();
    const draft = await getDraft(fixture, responseFor("add_bill", { amount: "10.00", note: "Grocery" }));
    await confirm(fixture, draft.draftId!);
    const order = await prisma.order.findFirstOrThrow({ where: { voiceDraftId: draft.draftId }, include: { items: true } });
    expect(order.items).toHaveLength(1);
    expect(order.items[0].productId).toBe(fixture.quickSaleId);
    expect(order.items[0].quantity.toFixed(3)).toBe("1.000");
    expect(order.items[0].unitPrice.toFixed(2)).toBe("10.00");
    expect(order.items[0].productName).toBe("Quick sale — Grocery");
  });

  it("records credit sales and customer payments as signed ledger entries", async () => {
    const fixture = await createFixture();
    const product = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const saleDraft = await getDraft(fixture, responseFor("add_credit", {
      customer: (await prisma.customer.findUniqueOrThrow({ where: { id: fixture.customerId } })).name,
      items: [{ name: product.name, quantity: "1", unit: "piece" }],
    }));
    const saleId = saleDraft.draftId!;
    await confirm(fixture, saleId);
    const creditEntry = await prisma.ledgerEntry.findFirstOrThrow({ where: { voiceDraftId: saleId, type: "CREDIT_SALE" } });
    expect(creditEntry.amount.toFixed(2)).toBe("3.24");

    const paymentDraft = await getDraft(fixture, responseFor("receive_payment", {
      amount: "2.00",
      customer: (await prisma.customer.findUniqueOrThrow({ where: { id: fixture.customerId } })).name,
    }));
    await confirm(fixture, paymentDraft.draftId!);
    expect((await prisma.ledgerEntry.findFirstOrThrow({ where: { voiceDraftId: paymentDraft.draftId, type: "PAYMENT" } })).amount.toFixed(2)).toBe("-2.00");
    expect((await prisma.customerPayment.findFirstOrThrow({ where: { voiceDraftId: paymentDraft.draftId } })).source).toBe("voice");
  });

  it("lets a user resolve an unknown or ambiguous credit customer before confirmation", async () => {
    const fixture = await createFixture();
    const product = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const unknown = await getDraft(fixture, responseFor("add_credit", {
      customer: "Unlisted customer",
      items: [{ name: product.name, quantity: "1", unit: "piece" }],
    }));
    expect(unknown.needs_review).toBe(true);
    const createdCredit = await confirm(fixture, unknown.draftId!, {
      reviewed: true,
      createCustomerName: "New voice customer",
      items: [{ productId: fixture.productId, quantity: "1", unit: "PIECE", unitPrice: "3.00" }],
    });
    expect(createdCredit.status).toBe("confirmed");
    expect(await prisma.customer.findFirst({ where: { voiceDraftId: unknown.draftId, source: "voice" } })).not.toBeNull();

    const [first, second] = await Promise.all([
      prisma.customer.create({ data: { name: `Ali Raza ${randomUUID().slice(0, 5)}` } }),
      prisma.customer.create({ data: { name: `Ali Rafi ${randomUUID().slice(0, 5)}` } }),
    ]);
    fixture.extraCustomerIds.push(first.id, second.id);
    await prisma.customerAlias.createMany({
      data: [
        { customerId: first.id, alias: "Ali Ra", normalizedAlias: "ali ra" },
        { customerId: second.id, alias: "Ali Ra", normalizedAlias: "ali ra" },
      ],
    });
    const ambiguous = await getDraft(fixture, responseFor("add_credit", {
      customer: "Ali Ra",
      items: [{ name: product.name, quantity: "1", unit: "piece" }],
    }));
    expect(ambiguous.needs_review).toBe(true);
    const customerCandidates = "ambiguities" in ambiguous && "customer" in ambiguous.ambiguities
      ? ambiguous.ambiguities.customer ?? []
      : [];
    const matchingCustomers = customerCandidates.filter(
      (candidate): candidate is typeof candidate & { id: string } => typeof candidate.id === "string",
    );
    expect(matchingCustomers.length).toBeGreaterThan(1);
    const selected = matchingCustomers[0];
    await confirm(fixture, ambiguous.draftId!, {
      reviewed: true,
      customerId: selected.id,
      items: [{ productId: fixture.productId, quantity: "1", unit: "PIECE", unitPrice: "3.00" }],
    });
    expect(await prisma.order.findFirst({ where: { voiceDraftId: ambiguous.draftId, customerId: selected.id } })).not.toBeNull();
  });

  it("rolls back a claimed draft and leaves it pending when confirmation fails", async () => {
    const fixture = await createFixture();
    const product = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const draft = await getDraft(fixture, responseFor("add_bill", {
      items: [{ name: product.name, quantity: "1", unit: "piece" }],
    }));
    await expect(confirm(fixture, draft.draftId!, {
      items: [{ productId: 999_999, quantity: "1", unit: "PIECE", unitPrice: "3.00" }],
    })).rejects.toThrow("Choose a product from the matching options.");
    expect((await prisma.voiceDraft.findUniqueOrThrow({ where: { id: draft.draftId! } })).status).toBe("PENDING");
    expect(await prisma.order.count({ where: { voiceDraftId: draft.draftId } })).toBe(0);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).stock.toFixed(3)).toBe("10.000");
  });

  it("creates a reviewed product, blocks duplicates and cashiers, and allows one undo", async () => {
    const fixture = await createFixture();
    const name = `چینی ${randomUUID().slice(0, 6)}`;
    const payload = responseFor("add_product", { items: [{ name, quantity: "20", unit: "kg", price: "150", cost_price: "120" }] });
    await expect(getDraft(fixture, payload, "CASHIER")).rejects.toMatchObject({ status: 403 });

    const draft = await getDraft(fixture, payload);
    expect(draft.needs_review).toBe(false);
    expect((draft.fields as { product: unknown }).product).toMatchObject({ name, price: "150", costPrice: "120", stock: "20", unit: "KG" });
    const product = { name, category: "General", price: "150", costPrice: "120", stock: "20", unit: "KG" };
    await confirm(fixture, draft.draftId!, { product });
    const saved = await prisma.product.findFirstOrThrow({ where: { name } });
    expect([saved.price.toFixed(2), saved.stock.toFixed(3), saved.unit]).toEqual(["150.00", "20.000", "KG"]);

    const duplicate = await getDraft(fixture, payload);
    await expect(confirm(fixture, duplicate.draftId!, { product })).rejects.toMatchObject({ status: 409 });

    await undoVoiceDraft(fixture.userId, draft.draftId!);
    expect(await prisma.product.count({ where: { name } })).toBe(0);
  });

  it("adds and removes stock directly from a clear command, with an audit trail and undo", async () => {
    const fixture = await createFixture();
    const { name } = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).stock.toFixed(3);
    const add = responseFor("add_stock", { items: [{ name, quantity: "10", unit: null }] });
    await expect(getDraft(fixture, add, "CASHIER")).rejects.toMatchObject({ status: 403 });

    const added = await getDraft(fixture, add);
    expect(added.needs_review).toBe(false);
    const results = await Promise.all([confirm(fixture, added.draftId!), confirm(fixture, added.draftId!)]);
    expect(results.map((result) => result.status).sort()).toEqual(["already_confirmed", "confirmed"]);
    expect(results.find((result) => "message" in result)).toMatchObject({ message: { en: `10 added to ${name}. Stock is now 20.` } });
    expect(await stock()).toBe("20.000");
    expect(await prisma.stockMovement.findFirstOrThrow({ where: { voiceDraftId: added.draftId } }))
      .toMatchObject({ type: "ADJUSTMENT", source: "voice", userId: fixture.userId });

    const removed = await getDraft(fixture, responseFor("remove_stock", { items: [{ name, quantity: "15", unit: "piece" }] }));
    await confirm(fixture, removed.draftId!);
    expect(await stock()).toBe("5.000");
    await expect(undoVoiceDraft(fixture.userId, added.draftId!)).rejects.toMatchObject({ status: 409 });
    await undoVoiceDraft(fixture.userId, removed.draftId!);
    await undoVoiceDraft(fixture.userId, added.draftId!);
    expect(await stock()).toBe("10.000");

    const tooMany = await getDraft(fixture, responseFor("remove_stock", { items: [{ name, quantity: "11", unit: "piece" }] }));
    await expect(confirm(fixture, tooMany.draftId!)).rejects.toMatchObject({ status: 409 });
    const noQuantity = await getDraft(fixture, responseFor("add_stock", { items: [{ name, quantity: null, unit: null }] }));
    expect(noQuantity.needs_review).toBe(true);
    await expect(confirm(fixture, noQuantity.draftId!)).rejects.toMatchObject({ status: 422 });
    expect(await stock()).toBe("10.000");
  });

  it("changes a price, restores it on undo, and answers stock questions", async () => {
    const fixture = await createFixture();
    const { name } = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const price = async () => (await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).price.toFixed(2);
    const draft = await getDraft(fixture, responseFor("update_price", { items: [{ name, quantity: null, unit: null, price: "120" }] }));
    expect(draft.needs_review).toBe(false);
    await confirm(fixture, draft.draftId!);
    expect(await price()).toBe("120.00");
    await undoVoiceDraft(fixture.userId, draft.draftId!);
    expect(await price()).toBe("3.00");

    const answer = await getDraft(fixture, responseFor("check_stock", { items: [{ name, quantity: null, unit: null }] }), "CASHIER");
    expect(answer).toMatchObject({ readOnly: true, fields: { stock: [{ name, stock: "10", unit: "PIECE" }] } });
  });

  it("matches an Urdu spelling to an English product and explains unknown products and requests", async () => {
    const fixture = await createFixture();
    await prisma.product.update({ where: { id: fixture.productId }, data: { name: "Zinger Burger" } });
    const draft = await getDraft(fixture, responseFor("add_stock", { items: [{ name: "زنگر برگر", quantity: "10", unit: null }] }));
    expect(draft.needs_review).toBe(false);
    expect((draft.fields as { items: unknown[] }).items[0]).toMatchObject({ resolvedProductId: fixture.productId });

    await expect(getDraft(fixture, responseFor("add_stock", { items: [{ name: "Xylophone", quantity: "1", unit: null }] })))
      .rejects.toMatchObject({ status: 422, message: expect.stringContaining('no product called "Xylophone"') });
    await expect(getDraft(fixture, responseFor("unknown", { confirm_text: "کیا کرنا ہے؟" })))
      .rejects.toMatchObject({ status: 422, spoken: "کیا کرنا ہے؟" });
    expect(await getVoiceProductNames(fixture.userId)).toContain("Zinger Burger");
  });

  it("asks for review when quantity or unit was not spoken", async () => {
    const fixture = await createFixture();
    const { name } = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const draft = await getDraft(fixture, responseFor("add_bill", { items: [{ name, quantity: null, unit: null, price: null }] }));
    expect(draft.needs_review).toBe(true);
    expect((draft.fields as { items: unknown[] }).items[0]).toMatchObject({ quantity: "1", inputUnit: "PIECE", needsUnitChoice: false });
  });

  it("accepts a noise response without an LLM provider and reports it as unclear speech", async () => {
    const fixture = await createFixture();
    const parsed = voiceBrainResponseSchema.parse({ result: { action: "unknown" }, transcript: "", stt_provider: "groq", llm_provider: null });
    await expect(createVoiceCommand(fixture.userId, "ADMIN", parsed)).rejects.toMatchObject({ status: 422 });
  });

  it("explains low stock instead of returning a server error", async () => {
    const fixture = await createFixture();
    const { name } = await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } });
    const draft = await getDraft(fixture, responseFor("add_bill", { items: [{ name, quantity: "50", unit: "piece" }] }));
    await expect(confirm(fixture, draft.draftId!)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Not enough stock") });
  });

  it("creates the hidden Quick sale product when missing and resolves a spoken yesterday", async () => {
    const fixture = await createFixture();
    await prisma.product.delete({ where: { id: fixture.quickSaleId } });
    const bill = await getDraft(fixture, responseFor("add_bill", { amount: "500" }));
    await confirm(fixture, bill.draftId!, { reviewed: true, amount: "500" });
    expect((await prisma.order.findFirstOrThrow({ where: { voiceDraftId: bill.draftId } })).subtotal.toFixed(2)).toBe("500.00");
    fixture.quickSaleId = (await prisma.product.findFirstOrThrow({ where: { shopId: "main", sku: "SYSTEM-QUICK-SALE" } })).id;

    const expense = await getDraft(fixture, responseFor("add_expense", { amount: "10", note: "tea", date: "yesterday" }));
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(new Date((expense.fields as { date: string }).date).toDateString()).toBe(yesterday.toDateString());
  });

  it("creates expense and customer records with opening ledger source metadata", async () => {
    const fixture = await createFixture();
    const expenseDraft = await getDraft(fixture, responseFor("add_expense", { amount: "12.35", note: fixture.categoryName }));
    expect(expenseDraft.needs_review).toBe(false);
    const expenseName = (expenseDraft.fields as { category?: { name: string } }).category?.name;
    expect(expenseName).toBeTruthy();
    const expenseResult = await confirm(fixture, expenseDraft.draftId!, {
      reviewed: true,
      amount: "12.35",
      note: "Power bill",
      categoryId: fixture.categoryId,
    });
    expect(expenseResult.status).toBe("confirmed");
    expect((await prisma.expense.findFirstOrThrow({ where: { voiceDraftId: expenseDraft.draftId } })).source).toBe("voice");

    const customerDraft = await getDraft(fixture, responseFor("add_customer", {
      customer: `علی ${randomUUID().slice(0, 6)}`,
      amount: "5.25",
    }));
    const created = await confirm(fixture, customerDraft.draftId!, {
      reviewed: true,
      createCustomerName: `نیا گاہک ${randomUUID().slice(0, 6)}`,
    });
    expect(created.status).toBe("confirmed");
    const customer = await prisma.customer.findFirstOrThrow({ where: { voiceDraftId: customerDraft.draftId } });
    expect(customer.source).toBe("voice");
    expect((await prisma.ledgerEntry.findFirstOrThrow({ where: { voiceDraftId: customerDraft.draftId, type: "OPENING" } })).amount.toFixed(2)).toBe("5.25");
  });

  it("returns check-balance and daily-summary results without creating drafts", async () => {
    const fixture = await createFixture();
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: fixture.customerId } });
    const balance = await getDraft(fixture, responseFor("check_balance", { customer: customer.name }));
    expect("readOnly" in balance && balance.readOnly).toBe(true);
    expect(balance.draftId).toBeNull();
    const summary = await getDraft(fixture, responseFor("daily_summary"));
    expect("readOnly" in summary && summary.readOnly).toBe(true);
    expect(await prisma.voiceDraft.count({ where: { userId: fixture.userId } })).toBe(0);
  });

  it("does the steps of one command in order: new product, sale of it, stock and receipt", async () => {
    const fixture = await createFixture();
    await expect(getDraft(fixture, responseFor("print_bill"))).rejects.toMatchObject({ status: 422 });
    const name = `Step Cola ${randomUUID().slice(0, 8)}`;
    const command = voiceBrainResponseSchema.parse({
      ...responseFor("add_product", { items: [{ name, quantity: "10", unit: "piece", price: "50" }] }),
      more: [
        responseFor("add_bill", { items: [{ name, quantity: "3", unit: "piece" }] }).result,
        responseFor("add_stock", { items: [{ name, quantity: "5", unit: "piece" }] }).result,
        responseFor("print_bill").result,
      ],
    });
    const created = await getDraft(fixture, command);
    await confirmVoiceDraft(fixture.userId, "ADMIN", voiceConfirmInputSchema.parse({
      draftId: created.draftId,
      choices: { product: { name, category: "General", price: "50", stock: "10", unit: "PIECE" } },
    }));
    for (const step of command.more.slice(0, 2)) {
      const draft = await getDraft(fixture, { result: step });
      expect(draft.needs_review).toBe(false);
      await confirm(fixture, draft.draftId!);
    }
    const product = await prisma.product.findFirstOrThrow({ where: { name } });
    expect(product.stock.toNumber()).toBe(12);

    const receipt = await getDraft(fixture, { result: command.more[2] }, "CASHIER");
    expect(receipt).toMatchObject({ draftId: null, readOnly: true, action: "print_bill" });
    const { order } = receipt.fields as { order: { id: string; items: { productName: string; quantity: Prisma.Decimal }[] } };
    expect(order.items.map((item) => [item.productName, item.quantity.toNumber()])).toEqual([[name, 3]]);

    await prisma.stockMovement.deleteMany({ where: { productId: product.id } });
    await prisma.order.delete({ where: { id: order.id } });
    await prisma.product.delete({ where: { id: product.id } });
  });

  it("rejects unauthorized actions, out-of-range values, expired drafts, and cross-user confirmation", async () => {
    const fixture = await createFixture();
    await expect(getDraft(fixture, responseFor("add_expense", { amount: "1.00", note: "misc" }), "CASHIER"))
      .rejects.toMatchObject({ status: 403 });

    process.env.VOICE_MAX_AMOUNT = "5";
    await expect(getDraft(fixture, responseFor("receive_payment", {
      amount: "6.00",
      customer: (await prisma.customer.findUniqueOrThrow({ where: { id: fixture.customerId } })).name,
    }))).rejects.toMatchObject({ status: 422 });
    process.env.VOICE_MAX_AMOUNT = "200000";

    const expired = await getDraft(fixture, responseFor("add_bill", {
      items: [{ name: (await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).name, quantity: "1", unit: "piece" }],
    }));
    const expiredId = expired.draftId!;
    await prisma.voiceDraft.update({ where: { id: expiredId }, data: { expiresAt: new Date(Date.now() - 1_000) } });
    await expect(confirm(fixture, expiredId)).rejects.toMatchObject({ status: 410 });

    const foreign = await getDraft(fixture, responseFor("add_bill", {
      items: [{ name: (await prisma.product.findUniqueOrThrow({ where: { id: fixture.productId } })).name, quantity: "1", unit: "piece" }],
    }));
    await expect(confirmVoiceDraft(
      fixture.otherUserId,
      "ADMIN",
      voiceConfirmInputSchema.parse({ draftId: foreign.draftId }),
    )).rejects.toMatchObject({ status: 404 });
  });

  it("validates malformed brain responses and reports an unavailable upstream as 503", async () => {
    const fixture = await createFixture();
    await expect(createVoiceCommand(fixture.userId, "ADMIN", { result: { action: "add_bill", amount: "not-money" } }))
      .rejects.toBeInstanceOf(Error);

    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    serverClosed = true;
    await expect(understandText("test request")).rejects.toMatchObject({ status: 503 });
  });

  it("can parse the typed confirmation money fields as Decimal", () => {
    const input = voiceConfirmInputSchema.parse({ draftId: randomUUID(), choices: { amount: "1.25" } });
    expect(input.choices.amount).toBeInstanceOf(Prisma.Decimal);
  });
});
