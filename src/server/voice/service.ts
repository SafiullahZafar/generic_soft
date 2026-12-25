import "server-only";

import { presentProduct, recipeInclude, returnMaterials } from "@/server/services/material-service";
import { Prisma, type Prisma as PrismaTypes, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  customerCreateInput,
  customerPaymentInput,
  expenseInput,
  productInput,
  saleInput,
  voiceBrainResponseSchema,
  voiceConfirmInputSchema,
} from "@/lib/validation";
import { decimal, money } from "@/lib/decimal-math";
import { createCustomer, createCustomerPayment, getCustomerBalance } from "@/server/services/customer-service";
import { createExpense } from "@/server/services/expense-service";
import { createProduct, findOrCreateCategory } from "@/server/services/product-service";
import { createOrder, type OrderLineOverride } from "@/server/services/order-service";
import { isValidBaseQuantity, normalizeQuantity, type InputUnit } from "@/server/services/quantity-units";
import { normalizeText } from "@/server/services/normalize-text";
import { normalizeInputUnit, resolveVoiceEntities } from "@/server/voice/resolve";
import { voiceAmountLimit, VoiceGatewayError } from "@/server/voice/gateway";
import { answerQuestion, findPage } from "@/server/voice/answers";
import {
  FORM_ACTIONS, materialStock, prepareVoiceForm, saveVoiceForm, splitStockStep, undoStockMovements, undoVoiceForm, type VoiceShop,
} from "@/server/voice/shop-actions";
import { UserError } from "@/lib/user-error";
import { voiceFormSchema } from "@/lib/voice-form";
import { allowedFeatures, type AppRole, type Feature } from "@/lib/access";
import { prisma as allShops } from "@/lib/prisma";
import { shopDb } from "@/lib/shop-db";

type VoiceAction = z.infer<typeof voiceBrainResponseSchema>["result"]["action"];
type CommandResult = z.infer<typeof voiceBrainResponseSchema>["result"];
type ConfirmChoices = z.infer<typeof voiceConfirmInputSchema>["choices"];
type ItemChoice = NonNullable<ConfirmChoices["items"]>[number];

const storedPayloadSchema = z.object({
  result: voiceBrainResponseSchema.shape.result,
  resolution: z.object({
    customer: z.object({
      resolvedId: z.string().nullable(),
      candidates: z.array(z.object({ id: z.string(), name: z.string(), score: z.number() })),
      needsChoice: z.boolean(),
    }),
    category: z.object({
      id: z.number().int().positive().nullable(),
      name: z.string().nullable(),
      ambiguous: z.boolean(),
      candidates: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
    }).nullable(),
    items: z.array(z.object({
      name: z.string(),
      quantity: z.string(),
      inputUnit: z.string(),
      price: z.string().nullable(),
      resolvedProductId: z.number().int().positive().nullable(),
      candidateProductIds: z.array(z.number().int().positive()),
      candidateProducts: z.array(z.object({
        id: z.number().int().positive(),
        name: z.string(),
        price: z.string(),
        unit: z.enum(["KG", "PIECE", "LITER"]),
        score: z.number(),
      })),
      needsProductChoice: z.boolean(),
      needsUnitChoice: z.boolean(),
      needsPriceChoice: z.boolean(),
    })),
    quickSaleProductId: z.number().int().positive().nullable(),
  }),
  needsReview: z.boolean(),
  form: voiceFormSchema.nullable().default(null),
});

type StoredItem = z.infer<typeof storedPayloadSchema>["resolution"]["items"][number];

const priceAuditSchema = z.object({
  previousPrices: z.array(z.object({ productId: z.number(), before: z.string(), after: z.string() })).min(1),
});

export class VoiceServiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "VoiceServiceError";
  }
}

/** The request was heard but cannot be acted on. `spoken` is the Urdu wording of the same problem. */
export class VoiceUnclearError extends VoiceServiceError {
  constructor(message: string, readonly spoken: string, readonly transcript?: string, status = 422) {
    super(message, status);
    this.name = "VoiceUnclearError";
  }
}

type VoiceMessage = { en: string; ur: string };
type CreatedRecord = {
  resultRef: string;
  recordId: string | number;
  message: VoiceMessage;
  previousPrices?: { productId: number; before: string; after: string }[];
  undo?: unknown;
  canUndo?: boolean;
};

const STOCK_ACTIONS: VoiceAction[] = ["add_stock", "remove_stock"];
const CATALOG_ACTIONS: VoiceAction[] = [...STOCK_ACTIONS, "update_price"];

function configuredAmountLimit() {
  try {
    return voiceAmountLimit();
  } catch (error) {
    if (error instanceof VoiceGatewayError) throw new VoiceServiceError(error.message, error.status);
    throw error;
  }
}

/** The part of the software each action belongs to, so voice cannot do what a user may not do by hand. */
const actionFeature: Partial<Record<VoiceAction, Feature>> = {
  add_bill: "Sales", add_credit: "Sales", print_bill: "Orders",
  receive_payment: "Customers", add_customer: "Customers", check_balance: "Customers",
  add_product: "Products", update_price: "Products", check_stock: "Products",
  add_stock: "Inventory", remove_stock: "Inventory", add_expense: "Expenses",
};
const CASHIER_ACTIONS: VoiceAction[] = [
  "add_bill", "add_credit", "receive_payment", "check_balance", "check_stock", "daily_summary", "print_bill",
  "report", "open_page",
];

/** The user's own shop, and which parts of the software they may use. */
async function voiceUser(userId: string) {
  const user = await allShops.user.findUniqueOrThrow({
    where: { id: userId },
    select: { shopId: true, role: true, isSuperAdmin: true, isDemo: true, features: true },
  });
  const prisma = shopDb(user.shopId);
  const settings = await prisma.storeSettings.findFirst({ select: { businessType: true, recipeMode: true } });
  const features = allowedFeatures(user);
  const kitchen = settings?.businessType === "KITCHEN";
  const average = kitchen && settings.recipeMode === "AVERAGE";
  const shop: VoiceShop = { db: prisma, userId, role: user.role, features, kitchen, average, checkAmount };
  return { prisma, features, shop };
}

/** A problem of the shared services, told the way voice tells it. */
function asVoiceError(error: unknown, transcript?: string) {
  if (!(error instanceof UserError)) return error;
  return error.spoken ? new VoiceUnclearError(error.message, error.spoken, transcript, error.status) : new VoiceServiceError(error.message, error.status);
}

function assertActionAllowed(role: AppRole, features: Feature[], action: VoiceAction) {
  const feature = actionFeature[action];
  if ((role === "CASHIER" && !CASHIER_ACTIONS.includes(action)) || (feature && !features.includes(feature))) {
    throw new VoiceServiceError("Your role cannot use voice for this action.", 403);
  }
}

function checkAmount(value: string | null | undefined, field: string) {
  if (value === null || value === undefined) return;
  const amount = decimal(value);
  if (!amount.gt(0) || amount.gt(configuredAmountLimit())) {
    throw new VoiceServiceError(`${field} must be greater than zero and within the configured voice amount limit.`, 422);
  }
}

/** "10%" or "50" as money off this subtotal; null when it cannot be read. */
function discountAmount(value: string | null | undefined, subtotal: Prisma.Decimal) {
  if (!value) return new Prisma.Decimal(0);
  const [, digits, percent] = /^(\d+(?:\.\d+)?)\s*(%|percent|فیصد)?$/i.exec(value.trim()) ?? [];
  if (!digits) return null;
  return money(percent ? subtotal.mul(digits).div(100) : digits);
}

function resolveSpokenDay(value: string | null | undefined) {
  if (value !== "today" && value !== "yesterday") return value ?? null;
  const day = new Date();
  if (value === "yesterday") day.setDate(day.getDate() - 1);
  day.setHours(12, 0, 0, 0);
  return day.toISOString();
}

function balanceLabel(balance: Prisma.Decimal) {
  if (balance.isZero()) return "Settled";
  return balance.isPositive() ? "Due" : "Advance";
}

async function ensureQuickSaleProduct(prisma: PrismaClient) {
  const sku = "SYSTEM-QUICK-SALE";
  if (await prisma.product.findFirst({ where: { sku }, select: { id: true } })) return;
  const category = await findOrCreateCategory(prisma, "General");
  await prisma.product.create({
    data: {
      sku, name: "Quick sale", price: "0.01", costPrice: "0", stock: "0", reorderLevel: "0",
      trackStock: false, isSystem: true, categoryId: category.id,
    },
  });
}

async function buildProductFields(prisma: PrismaClient, result: CommandResult) {
  const item = result.items[0];
  const spokenUnit = item?.unit ? normalizeInputUnit(item.unit) : "PIECE";
  const unit = spokenUnit === "KG" || spokenUnit === "LITER" ? spokenUnit : "PIECE";
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    select: { name: true },
  });
  const spokenCategory = normalizeText(result.note ?? "");
  const matched = categories.find((category) => spokenCategory && normalizeText(category.name) === spokenCategory);
  return {
    name: item?.name ?? "",
    category: matched?.name ?? "General",
    price: item?.price ?? "",
    costPrice: item?.cost_price ?? "",
    stock: item?.quantity ?? "0",
    unit,
    categories: categories.map((category) => category.name),
    needsReview: result.items.length !== 1 || !item?.price ||
      Boolean(item?.unit && spokenUnit !== unit) || Boolean(spokenCategory && !matched),
  };
}

function parseVoiceDate(value: string | null | undefined) {
  if (!value) return new Date();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new VoiceServiceError("The spoken date needs review. Edit the date before saving.", 422);
  }
  return parsed;
}

function buildNeedsReview(result: CommandResult, resolution: Awaited<ReturnType<typeof resolveVoiceEntities>>) {
  return result.needs_review ||
    (!["add_product", "update_price"].includes(result.action) && result.items.some((item) => !item.quantity)) ||
    (CATALOG_ACTIONS.includes(result.action) && !result.items.length) ||
    (result.action === "update_price" && result.items.some((item) => !item.price)) ||
    (result.confidence !== undefined && result.confidence < 0.7) ||
    discountAmount(result.discount, new Prisma.Decimal(0)) === null ||
    resolution.customer.needsChoice ||
    (result.action === "add_expense" && Boolean(resolution.category?.ambiguous || !resolution.category?.id)) ||
    resolution.items.some((item) => item.needsProductChoice || item.needsUnitChoice || item.needsPriceChoice) ||
    (["add_bill", "add_credit"].includes(result.action) && !resolution.items.length && !result.amount) ||
    (resolution.items.some((item) => item.name === "Quick sale") && !result.amount) ||
    (result.action === "add_credit" && !resolution.customer.resolvedId) ||
    (result.action === "add_expense" && (!result.amount || !result.note)) ||
    (result.action === "receive_payment" && (!result.amount || !resolution.customer.resolvedId)) ||
    (result.action === "add_customer" && !result.customer);
}

function maximumQuantity(action: VoiceAction) {
  return STOCK_ACTIONS.includes(action) ? 10_000 : 1000;
}

function plainNumber(value: Prisma.Decimal) {
  return value.toDecimalPlaces(3).toString();
}

/** Names of products and raw materials, sent with each command so misspelled or Urdu names map to real ones. */
export async function getVoiceProductNames(userId: string) {
  const { prisma, shop } = await voiceUser(userId);
  const [products, materials] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true, isSystem: false },
      orderBy: { updatedAt: "desc" },
      take: shop.kitchen ? 100 : 200,
      select: { name: true },
    }),
    shop.kitchen
      ? prisma.material.findMany({ where: { isActive: true }, orderBy: { updatedAt: "desc" }, take: 100, select: { name: true } })
      : [],
  ]);
  return [...new Set([...products, ...materials].map(({ name }) => name))];
}

function readOnlyResponse(
  action: "check_balance" | "daily_summary" | "check_stock" | "print_bill" | "report" | "open_page",
  transcript: string | undefined,
  data: Record<string, unknown>,
) {
  return {
    draftId: null,
    action,
    fields: data,
    confirm_text: action === "daily_summary" ? "Here is today's summary."
      : action === "print_bill" ? "Here is the receipt."
      : action === "check_stock" ? "Here is the stock." : "Here is the customer balance.",
    needs_review: false,
    ambiguities: {},
    transcript,
    readOnly: true,
  };
}

const NOTHING_RESOLVED = {
  customer: { resolvedId: null, candidates: [], needsChoice: false }, category: null, items: [], quickSaleProductId: null,
};

/** Actions that are checked in a form built by the server, and questions about the business. */
async function prepareShopAction(shop: VoiceShop, spoken: CommandResult, result: CommandResult, transcript: string | undefined) {
  if (result.action === "open_page") return readOnlyResponse("open_page", transcript, { page: findPage(shop, result.name ?? result.note) });
  // The period of a report ("week") is not a day.
  if (result.action === "report") return readOnlyResponse("report", transcript, { answer: await answerQuestion(shop, spoken) });
  checkAmount(result.amount, "Amount");
  const { form, needsReview } = await prepareVoiceForm(shop, result);
  const payload = storedPayloadSchema.parse({ result, resolution: NOTHING_RESOLVED, needsReview, form });
  const draft = await shop.db.voiceDraft.create({
    data: {
      userId: shop.userId,
      action: result.action,
      payload: JSON.stringify(payload),
      status: "PENDING",
      expiresAt: new Date(Date.now() + 5 * 60_000),
    },
  });
  return {
    draftId: draft.id,
    action: result.action,
    fields: { form },
    confirm_text: form.title.en,
    needs_review: needsReview,
    ambiguities: {},
    transcript,
  };
}

export async function createVoiceCommand(userId: string, role: AppRole, rawResponse: unknown) {
  const response = voiceBrainResponseSchema.parse(rawResponse);
  try {
    return await prepareCommand(userId, role, response);
  } catch (error) {
    throw asVoiceError(error, response.transcript);
  }
}

async function prepareCommand(userId: string, role: AppRole, response: z.infer<typeof voiceBrainResponseSchema>) {
  const result = { ...response.result, date: resolveSpokenDay(response.result.date) };
  if (result.action === "add_bill" && result.payment === "credit") result.action = "add_credit";
  // A cashier may see today's sales, not the other reports.
  if (role === "CASHIER" && result.action === "report" && result.kind === "sales") result.action = "daily_summary";
  const { prisma, features, shop } = await voiceUser(userId);
  assertActionAllowed(role, features, result.action);
  if (result.action === "report" || result.action === "open_page" || FORM_ACTIONS.includes(result.action)) {
    return prepareShopAction(shop, response.result, result, response.transcript);
  }
  if (shop.kitchen && STOCK_ACTIONS.includes(result.action) && result.items.length) {
    const { materials, products } = await splitStockStep(shop, result);
    if (materials.length) {
      const rest = products.length ? [{ ...response.result, items: products }] : [];
      // Raw materials come in by buying them, because their price decides what a dish costs.
      const action = result.action === "add_stock" ? "buy" : result.action;
      return { ...await prepareShopAction(shop, response.result, { ...result, action, items: materials }, response.transcript), nextSteps: rest };
    }
  }
  if (result.action === "unknown") {
    const heard = response.transcript?.trim();
    throw new VoiceUnclearError(
      `${heard ? `I heard "${heard}", but` : "I"} couldn't tell what to do. Say the action and the name, for example ${shop.kitchen
        ? '"make a recipe burger with 150 gram chicken and 1 bun, price 450", "bought 10 kg chicken for 6500" or "sell 2 burger"'
        : '"add 10 chips in stock", "sell 2 chips" or "bought 24 cola for 1200"'}.`,
      result.confirm_text,
      heard,
    );
  }
  checkAmount(result.amount, "Amount");
  for (const item of result.items) {
    if (result.action !== "add_product" && item.quantity) {
      const quantity = decimal(item.quantity);
      if (!quantity.gt(0) || quantity.gt(maximumQuantity(result.action))) {
        throw new VoiceServiceError(`Each item quantity must be greater than zero and no more than ${maximumQuantity(result.action)}.`, 422);
      }
    }
    checkAmount(item.price, "Item price");
  }

  if (result.action === "add_bill" || result.action === "add_credit") await ensureQuickSaleProduct(prisma);
  const resolution = await resolveVoiceEntities(prisma, result);
  const materials = shop.kitchen && result.action === "check_stock" ? await materialStock(shop, result.items) : [];
  if (CATALOG_ACTIONS.includes(result.action) || result.action === "check_stock" && !materials.length) {
    if (!result.items.length && result.action !== "check_stock") {
      throw new VoiceUnclearError("Which product? Say its name too.", "کون سی پروڈکٹ؟ نام بھی بولیں۔", response.transcript);
    }
    const missing = resolution.items.find((item) => !item.candidateProductIds.length);
    if (missing) {
      throw new VoiceUnclearError(
        `There is no product called "${missing.name}". Create it first, or say the name as it is in your list.${result.items.length > 1 ? " The other products in this step were not changed either." : ""}`,
        `${missing.name} نام کی کوئی پروڈکٹ نہیں ملی۔ پہلے اسے بنائیں یا صحیح نام بولیں۔${result.items.length > 1 ? " اس کے ساتھ والی پروڈکٹس بھی نہیں بدلیں۔" : ""}`,
        response.transcript,
      );
    }
  }
  if (result.action === "print_bill") {
    const customerId = resolution.customer.resolvedId;
    const order = result.customer && !customerId ? null : await prisma.order.findFirst({
      where: { userId, status: "COMPLETED", ...(customerId ? { customerId } : {}) },
      orderBy: { createdAt: "desc" },
      include: {
        items: true,
        user: { select: { id: true, name: true, email: true } },
        customer: { select: { id: true, name: true } },
      },
    });
    if (!order) {
      throw new VoiceUnclearError(
        `You have no ${result.customer ? `bill for ${result.customer}` : "bill"} to print yet.`,
        "پرنٹ کرنے کے لیے کوئی بل نہیں ملا۔",
        response.transcript,
      );
    }
    return readOnlyResponse("print_bill", response.transcript, { order });
  }
  if (result.action === "check_stock") {
    const productIds = resolution.items.flatMap((item) => item.candidateProductIds);
    const products = result.items.length && !productIds.length ? [] : await prisma.product.findMany({
      where: { isActive: true, isSystem: false, ...(productIds.length ? { id: { in: productIds } } : { trackStock: true }) },
      orderBy: { stock: "asc" },
      take: 10,
      include: recipeInclude,
    });
    return readOnlyResponse("check_stock", response.transcript, {
      stock: [
        ...materials,
        ...products.map(presentProduct).map((product) => ({ name: product.name, stock: plainNumber(product.stock), unit: product.unit })),
      ],
    });
  }
  if (result.action === "daily_summary") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const [orders, expenses] = await Promise.all([
      prisma.order.findMany({
        where: { status: "COMPLETED", createdAt: { gte: start } },
        select: { total: true },
      }),
      prisma.expense.findMany({
        where: { voidedAt: null, date: { gte: start } },
        select: { amount: true },
      }),
    ]);
    const sales = orders.reduce((sum, order) => sum.plus(order.total), new Prisma.Decimal(0));
    const expenseTotal = expenses.reduce((sum, expense) => sum.plus(expense.amount), new Prisma.Decimal(0));
    return readOnlyResponse("daily_summary", response.transcript, {
      date: start.toISOString().slice(0, 10),
      sales: sales.toFixed(2),
      orders: orders.length,
      expenses: expenseTotal.toFixed(2),
    });
  }
  if (result.action === "check_balance") {
    if (resolution.customer.resolvedId) {
      const balance = await getCustomerBalance(prisma, resolution.customer.resolvedId);
      return readOnlyResponse("check_balance", response.transcript, {
        customerId: resolution.customer.resolvedId,
        customer: resolution.customer.candidates[0]?.name ?? result.customer,
        balance: balance.toFixed(2),
        balanceLabel: balanceLabel(balance),
      });
    }
    return {
      ...readOnlyResponse("check_balance", response.transcript, {}),
      needs_review: true,
      ambiguities: { customer: resolution.customer.candidates },
    };
  }

  const product = result.action === "add_product" ? await buildProductFields(prisma, result) : null;
  const needsReview = buildNeedsReview(result, resolution) || Boolean(product?.needsReview);
  const payload = storedPayloadSchema.parse({ result, resolution, needsReview });
  const draft = await prisma.voiceDraft.create({
    data: {
      userId,
      action: result.action,
      payload: JSON.stringify(payload),
      status: "PENDING",
      expiresAt: new Date(Date.now() + 5 * 60_000),
    },
  });
  return {
    draftId: draft.id,
    action: result.action,
    fields: {
      amount: result.amount ?? null,
      customer: result.customer ?? null,
      customerId: resolution.customer.resolvedId,
      customerCandidates: resolution.customer.candidates,
      items: resolution.items,
      note: result.note ?? null,
      date: result.date ?? null,
      discount: result.discount ?? null,
      phone: result.value ?? null,
      category: resolution.category,
      categoryCandidates: resolution.category?.candidates ?? [],
      product,
    },
    confirm_text: result.confirm_text,
    needs_review: needsReview,
    ambiguities: {
      ...(resolution.customer.needsChoice ? { customer: resolution.customer.candidates } : {}),
      ...(resolution.items.some((item) => item.needsProductChoice || item.needsUnitChoice || item.needsPriceChoice)
        ? { items: resolution.items } : {}),
      ...(resolution.category?.ambiguous ? { category: resolution.category } : {}),
    },
    transcript: response.transcript,
  };
}

function readStoredPayload(value: string | null) {
  if (!value) throw new VoiceServiceError("This voice draft is no longer available. Please start again.", 409);
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    throw new VoiceServiceError("This voice draft is invalid. Please start again.", 409);
  }
  return storedPayloadSchema.parse(json);
}

async function ensureCustomerChoice(
  transaction: PrismaTypes.TransactionClient,
  originalName: string | null | undefined,
  resolution: z.infer<typeof storedPayloadSchema>["resolution"]["customer"],
  choices: ConfirmChoices,
  action: VoiceAction,
  userId: string,
  voiceDraftId: string,
) {
  if (choices?.createCustomerName) {
    const normalized = normalizeText(choices.createCustomerName);
    const existing = await transaction.customer.findMany({
      where: { archived: false },
      include: { aliases: { select: { normalizedAlias: true } } },
    });
    const duplicate = existing.some((customer) =>
      normalizeText(customer.name) === normalized ||
      customer.aliases.some((alias) => alias.normalizedAlias === normalized),
    );
    if (duplicate) throw new VoiceServiceError("A customer with that name or alias already exists. Choose the existing customer.", 409);
    if (action !== "add_customer") {
      const input = customerCreateInput.parse({ name: choices.createCustomerName, openingBalance: "0", aliases: [] });
      const customer = await createCustomer(transaction, input, userId, "voice", voiceDraftId);
      return customer.id;
    }
    return null;
  }
  const customerId = choices?.customerId ?? resolution.resolvedId;
  if (!customerId) return null;
  const customer = await transaction.customer.findUnique({
    where: { id: customerId },
    include: { aliases: { select: { normalizedAlias: true } } },
  });
  if (!customer || customer.archived) throw new VoiceServiceError("Choose an active customer.", 422);
  const allowed = resolution.candidates.some((candidate) => candidate.id === customer.id) ||
    (originalName ? normalizeText(customer.name) === normalizeText(originalName) ||
      customer.aliases.some((alias) => alias.normalizedAlias === normalizeText(originalName)) : false);
  if (!allowed) throw new VoiceServiceError("That customer is not a valid match for the voice request.", 422);
  return customer.id;
}

async function chosenProduct(
  transaction: PrismaTypes.TransactionClient,
  item: StoredItem,
  productId: number | null | undefined,
) {
  if (!productId) throw new VoiceServiceError(`Choose a product for ${item.name}.`, 422);
  if (!item.candidateProductIds.includes(productId)) {
    const normalMatch = await transaction.product.findFirst({
      where: {
        id: productId,
        isActive: true,
        OR: [
          { name: { equals: item.name } },
          { aliases: { some: { normalizedAlias: normalizeText(item.name) } } },
        ],
      },
    });
    if (!normalMatch) throw new VoiceServiceError("Choose a product from the matching options.", 422);
  }
  const product = await transaction.product.findFirst({ where: { id: productId, isActive: true } });
  if (!product || (product.isSystem && product.sku !== "SYSTEM-QUICK-SALE")) {
    throw new VoiceServiceError("That product is unavailable for voice commands.", 422);
  }
  return product;
}

function chosenQuantity(
  item: StoredItem,
  choice: ItemChoice | undefined,
  product: { name: string; unit: "KG" | "PIECE" | "LITER" },
  action: VoiceAction,
) {
  const fromUnit = normalizeInputUnit(choice?.unit ?? item.inputUnit) as InputUnit | null;
  if (!fromUnit) throw new VoiceServiceError(`Choose a supported unit for ${item.name}.`, 422);
  if (item.needsUnitChoice && !choice?.unit) {
    throw new VoiceServiceError(`Confirm the unit for ${item.name} before saving.`, 422);
  }
  const spoken = decimal(choice?.quantity ?? item.quantity);
  if (spoken.gt(maximumQuantity(action))) {
    throw new VoiceServiceError(`Quantity for ${product.name} must be no more than ${maximumQuantity(action)}.`, 422);
  }
  const quantity = normalizeQuantity(spoken, fromUnit, product.unit);
  if (!quantity.gt(0) || !isValidBaseQuantity(quantity, product.unit)) {
    throw new VoiceServiceError(`Quantity for ${product.name} is not valid for its base unit.`, 422);
  }
  return quantity;
}

async function changeCatalog(
  transaction: PrismaTypes.TransactionClient,
  draft: { id: string; userId: string },
  action: VoiceAction,
  items: StoredItem[],
  choices: ConfirmChoices,
  lossReason: string | null,
): Promise<CreatedRecord> {
  if (!items.length) throw new VoiceServiceError("Say which product to change.", 422);
  const messages: VoiceMessage[] = [];
  const previousPrices: NonNullable<CreatedRecord["previousPrices"]> = [];
  let firstId = 0;
  for (const [index, item] of items.entries()) {
    const choice = choices?.items?.[index];
    const product = await chosenProduct(transaction, item, choice?.productId ?? item.resolvedProductId);
    if (product.isSystem) throw new VoiceServiceError("Choose a normal product.", 422);
    firstId ||= product.id;
    if (action === "update_price") {
      const spokenPrice = choice?.unitPrice ?? item.price;
      if (!spokenPrice) throw new VoiceServiceError(`Enter the new price for ${product.name}.`, 422);
      const price = money(spokenPrice);
      checkAmount(price.toFixed(2), "Price");
      await transaction.product.update({ where: { id: product.id }, data: { price } });
      previousPrices.push({ productId: product.id, before: product.price.toFixed(2), after: price.toFixed(2) });
      messages.push({
        en: `${product.name} price changed from ${product.price.toFixed(2)} to ${price.toFixed(2)}.`,
        ur: `${product.name} کی قیمت ${plainNumber(product.price)} سے بدل کر ${plainNumber(price)} کر دی۔`,
      });
      continue;
    }
    if (!product.trackStock) {
      throw new VoiceServiceError(product.madeToOrder
        ? `${product.name} is cooked from raw materials and has no stock of its own. Change the stock of its raw materials instead.`
        : `Stock is not tracked for ${product.name}.`, 422);
    }
    const quantity = chosenQuantity(item, choice, product, action);
    const adding = action === "add_stock";
    const updated = await transaction.product.updateMany({
      where: { id: product.id, ...(adding ? {} : { stock: { gte: quantity } }) },
      data: { stock: { increment: adding ? quantity : quantity.negated() } },
    });
    if (updated.count !== 1) {
      throw new VoiceServiceError(`Not enough stock: ${product.name} has only ${plainNumber(product.stock)}.`, 409);
    }
    await transaction.stockMovement.create({
      data: {
        productId: product.id,
        userId: draft.userId,
        type: "ADJUSTMENT",
        quantity: adding ? quantity : quantity.negated(),
        // Damaged, expired and lost goods are a loss in the profit reports.
        reason: adding ? "Voice stock added" : lossReason ?? "Voice stock removed",
        unitCost: product.costPrice,
        note: choices?.note || null,
        source: "voice",
        voiceDraftId: draft.id,
      },
    });
    const { stock } = await transaction.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true } });
    messages.push(adding ? {
      en: `${plainNumber(quantity)} added to ${product.name}. Stock is now ${plainNumber(stock)}.`,
      ur: `${product.name} میں ${plainNumber(quantity)} شامل کر دیے۔ اب اسٹاک ${plainNumber(stock)} ہے۔`,
    } : {
      en: `${plainNumber(quantity)} removed from ${product.name}. Stock is now ${plainNumber(stock)}.`,
      ur: `${product.name} سے ${plainNumber(quantity)} کم کر دیے۔ اب اسٹاک ${plainNumber(stock)} ہے۔`,
    });
  }
  return {
    resultRef: `${action === "update_price" ? "price" : "stock"}:${firstId}`,
    recordId: firstId,
    message: { en: messages.map(({ en }) => en).join(" "), ur: messages.map(({ ur }) => ur).join(" ") },
    ...(previousPrices.length ? { previousPrices } : {}),
  };
}

async function createVoiceRecords(
  transaction: PrismaTypes.TransactionClient,
  draft: { id: string; userId: string; action: string },
  payload: z.infer<typeof storedPayloadSchema>,
  choices: ConfirmChoices,
  shop: VoiceShop,
): Promise<CreatedRecord> {
  const result = payload.result;
  const action = draft.action as VoiceAction;
  if (payload.form) {
    const saved = await saveVoiceForm({ ...shop, db: transaction }, draft, payload.form, choices?.form);
    return { ...saved, canUndo: Boolean(saved.undo) };
  }
  if (CATALOG_ACTIONS.includes(action)) {
    const lossReason = ["DAMAGED", "EXPIRED", "LOST"].find((reason) => reason === result.kind) ?? null;
    return changeCatalog(transaction, draft, action, payload.resolution.items, choices, lossReason);
  }
  const amount = choices?.amount?.toFixed(2) ?? (result.amount ? money(result.amount).toFixed(2) : null);
  checkAmount(amount, "Amount");
  const note = choices?.note ?? result.note ?? "";
  const customerId = await ensureCustomerChoice(
    transaction,
    result.customer,
    payload.resolution.customer,
    choices,
    action,
    draft.userId,
    draft.id,
  );

  if (action === "add_customer") {
    const name = choices?.createCustomerName ?? result.customer;
    if (!name) throw new VoiceServiceError("Add the customer's name before saving.", 422);
    if (choices?.customerId) throw new VoiceServiceError("Choose create new customer or select an existing customer.", 422);
    const input = customerCreateInput.parse({
      name,
      phone: result.value?.slice(0, 40) ?? null,
      openingBalance: amount ?? "0",
      aliases: [],
    });
    const customer = await createCustomer(transaction, input, draft.userId, "voice", draft.id);
    return {
      resultRef: `customer:${customer.id}`,
      recordId: customer.id,
      message: { en: `Customer ${customer.name} added.`, ur: `گاہک ${customer.name} شامل کر دیا۔` },
    };
  }

  if (action === "add_product") {
    const product = choices?.product;
    if (!product) throw new VoiceServiceError("Review the product details before saving.", 422);
    checkAmount(product.price.toFixed(2), "Price");
    const normalizedName = normalizeText(product.name);
    const existing = await transaction.product.findMany({
      where: { isActive: true, isSystem: false },
      select: { name: true, aliases: { select: { normalizedAlias: true } } },
    });
    if (existing.some((candidate) => normalizeText(candidate.name) === normalizedName ||
        candidate.aliases.some((alias) => alias.normalizedAlias === normalizedName))) {
      throw new VoiceServiceError("A product with that name or alias already exists.", 409);
    }
    const parsed = productInput.safeParse({
      sku: `VOICE-${draft.id}`,
      name: product.name,
      category: product.category,
      image: "📦",
      price: product.price.toFixed(2),
      costPrice: product.costPrice?.toFixed(2) ?? "0",
      stock: product.stock.toFixed(3),
      unit: product.unit,
      aliases: [],
    });
    if (!parsed.success) throw new VoiceServiceError(parsed.error.issues[0]?.message ?? "Check the product details.", 422);
    const created = await createProduct(transaction, parsed.data);
    return {
      resultRef: `product:${created.id}`,
      recordId: created.id,
      message: {
        en: `Product ${created.name} created. Price ${created.price.toFixed(2)}, stock ${plainNumber(created.stock)}.`,
        ur: `پروڈکٹ ${created.name} بنا دی۔ قیمت ${plainNumber(created.price)}، اسٹاک ${plainNumber(created.stock)}۔`,
      },
    };
  }

  if (action === "add_expense") {
    const categoryId = choices?.categoryId ?? payload.resolution.category?.id;
    if (!categoryId) throw new VoiceServiceError("Choose an expense category before saving.", 422);
    const category = await transaction.expenseCategory.findUnique({ where: { id: categoryId } });
    if (!category) throw new VoiceServiceError("Choose an existing expense category.", 422);
    if (!amount) throw new VoiceServiceError("Enter the expense amount before saving.", 422);
    if (!note) throw new VoiceServiceError("Enter a short expense note before saving.", 422);
    const expenseDate = parseVoiceDate(choices?.date ?? result.date);
    const input = expenseInput.parse({
      date: expenseDate,
      categoryId,
      amount,
      paymentMethod: "CASH",
      description: note,
      recurring: false,
    });
    const expense = await createExpense(transaction, input, draft.userId, { source: "voice", voiceDraftId: draft.id });
    return {
      resultRef: `expense:${expense.id}`,
      recordId: expense.id,
      message: { en: `Expense of ${amount} saved: ${note}.`, ur: `${plainNumber(decimal(amount))} کا خرچہ لکھ دیا۔` },
    };
  }

  if (action === "receive_payment") {
    if (!customerId) throw new VoiceServiceError("Choose the customer before recording payment.", 422);
    if (!amount) throw new VoiceServiceError("Enter the payment amount before saving.", 422);
    const input = customerPaymentInput.parse({ amount, method: "CASH", note });
    const payment = await createCustomerPayment(transaction, customerId, input, draft.userId, "voice", draft.id);
    return {
      resultRef: `payment:${payment.id}`,
      recordId: payment.id,
      message: { en: `Payment of ${amount} recorded.`, ur: `${plainNumber(decimal(amount))} کی وصولی لکھ دی۔` },
    };
  }

  if (action !== "add_bill" && action !== "add_credit") {
    throw new VoiceServiceError("This voice action cannot create a record.", 422);
  }

  const quickSaleAmountOnly = (action === "add_bill" || action === "add_credit") && payload.resolution.items.length === 1 &&
    payload.resolution.items[0].name === "Quick sale";
  if (quickSaleAmountOnly && !amount) throw new VoiceServiceError("Enter the sale amount before saving.", 422);
  const chosenItems = choices?.items ?? [];
  const lines = new Map<number, { quantity: Prisma.Decimal; unitPrice: Prisma.Decimal; productName: string }>();

  for (const [index, item] of payload.resolution.items.entries()) {
    const itemChoice = chosenItems[index];
    const product = await chosenProduct(transaction, item, itemChoice?.productId ?? item.resolvedProductId);
    const quantity = chosenQuantity(item, itemChoice, product, action);
    const voicePrice = item.price;
    if (item.needsPriceChoice && !itemChoice?.unitPrice) {
      throw new VoiceServiceError(`Choose the spoken or catalog price for ${item.name}.`, 422);
    }
    const unitPrice = quickSaleAmountOnly
      ? money(amount!)
      : itemChoice?.unitPrice
        ? money(itemChoice.unitPrice)
        : voicePrice && decimal(voicePrice).eq(product.price)
          ? money(voicePrice)
          : product.price;
    if (!unitPrice.gt(0) || unitPrice.gt(configuredAmountLimit())) {
      throw new VoiceServiceError(`Price for ${item.name} exceeds the allowed amount.`, 422);
    }
    const productName = quickSaleAmountOnly
      ? `Quick sale${note ? ` — ${note}` : ""}`
      : product.name;
    const previous = lines.get(product.id);
    if (previous && (!previous.unitPrice.eq(unitPrice) || previous.productName !== productName)) {
      throw new VoiceServiceError(`The voice request has conflicting prices for ${product.name}. Review the items and try again.`, 422);
    }
    lines.set(product.id, {
      quantity: (previous?.quantity ?? new Prisma.Decimal(0)).plus(quantity),
      unitPrice,
      productName,
    });
  }

  if (action === "add_credit" && !customerId) {
    throw new VoiceServiceError("Choose a customer before saving a credit sale.", 422);
  }
  const subtotal = Array.from(lines.values()).reduce((sum, line) => sum.plus(money(line.unitPrice.mul(line.quantity))), new Prisma.Decimal(0));
  const discount = discountAmount(choices?.discount ?? result.discount, subtotal);
  if (!discount) throw new VoiceServiceError("Enter the discount as an amount such as 50, or as a percentage such as 10%.", 422);
  const sale = saleInput.parse({
    paymentMethod: action === "add_credit" ? "CREDIT" : result.payment === "card" ? "CARD" : "CASH",
    customerId: customerId ?? undefined,
    paidAmount: "0",
    discount: discount.toFixed(2),
    items: Array.from(lines, ([productId, line]) => ({
      productId,
      quantity: line.quantity.toFixed(3),
    })),
  });
  const lineOverrides = new Map<number, OrderLineOverride>(
    Array.from(lines, ([productId, line]) => [productId, { unitPrice: line.unitPrice, productName: line.productName }]),
  );
  const order = await createOrder(transaction, sale, draft.userId, {
    source: "voice",
    voiceDraftId: draft.id,
    lineOverrides,
  });
  if (order.total.gt(configuredAmountLimit())) {
    throw new VoiceServiceError("The sale total exceeds the configured voice amount limit.", 422);
  }
  const sold = Array.from(lines.values(), (line) => `${plainNumber(line.quantity)} ${line.productName}`).join(", ");
  const lessEn = discount.isZero() ? "" : ` Discount ${discount.toFixed(2)}.`;
  const lessUr = discount.isZero() ? "" : ` رعایت ${plainNumber(discount)}۔`;
  return {
    resultRef: `order:${order.id}`,
    recordId: order.id,
    message: action === "add_credit" ? {
      en: `Credit sale saved: ${sold}.${lessEn} Total ${order.total.toFixed(2)}.`,
      ur: `ادھار لکھ دیا۔${lessUr} کل رقم ${plainNumber(order.total)}۔`,
    } : {
      en: `Sale saved: ${sold}.${lessEn} Total ${order.total.toFixed(2)}${result.payment === "card" ? ", paid by card" : ""}.`,
      ur: `بل محفوظ ہو گیا۔${lessUr} کل رقم ${plainNumber(order.total)}۔`,
    },
  };
}

export async function confirmVoiceDraft(
  userId: string,
  role: AppRole,
  input: z.infer<typeof voiceConfirmInputSchema>,
) {
  const now = new Date();
  const { prisma, features, shop } = await voiceUser(userId);
  const existing = await prisma.voiceDraft.findFirst({ where: { id: input.draftId, userId } });
  if (!existing) throw new VoiceServiceError("Voice draft not found.", 404);
  if (existing.status === "CONFIRMED") {
    return { status: "already_confirmed" as const, resultRef: existing.resultRef };
  }
  if (existing.status !== "PENDING") throw new VoiceServiceError("This voice draft is no longer pending.", 409);
  if (existing.expiresAt <= now) {
    await prisma.voiceDraft.updateMany({
      where: { id: existing.id, userId, status: "PENDING", expiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    });
    throw new VoiceServiceError("This voice draft expired. Please record or type the request again.", 410);
  }
  const payload = readStoredPayload(existing.payload);
  assertActionAllowed(role, features, existing.action as VoiceAction);
  if (payload.needsReview && !input.choices?.reviewed) {
    throw new VoiceServiceError("Review and complete the highlighted fields before saving.", 422);
  }
  try {
    return await prisma.$transaction(async (transaction) => {
      const claim = await transaction.voiceDraft.updateMany({
        where: { id: existing.id, userId, status: "PENDING", expiresAt: { gt: now } },
        data: { status: "CONFIRMED" },
      });
      if (claim.count !== 1) {
        const current = await transaction.voiceDraft.findFirst({ where: { id: existing.id, userId } });
        if (current?.status === "CONFIRMED") {
          return { status: "already_confirmed" as const, resultRef: current.resultRef };
        }
        throw new VoiceServiceError("This voice draft is no longer pending or has expired.", 409);
      }
      const created = await createVoiceRecords(transaction, existing, payload, input.choices, shop);
      await transaction.voiceDraft.update({
        where: { id: existing.id },
        data: {
          confirmedAt: new Date(),
          resultRef: created.resultRef,
          auditData: JSON.stringify({
            editedFields: input.choices ?? {},
            ...(created.previousPrices ? { previousPrices: created.previousPrices } : {}),
            ...(created.undo ? { undo: created.undo } : {}),
          }),
        },
      });
      return { status: "confirmed" as const, resultRef: created.resultRef, recordId: created.recordId, message: created.message, canUndo: created.canUndo !== false };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof UserError) throw asVoiceError(error);
    // The order and quantity services report user-facing problems (such as low stock) as plain errors.
    if (error instanceof RangeError || (error instanceof Error && error.constructor === Error)) {
      throw new VoiceServiceError(error.message, 409);
    }
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    const current = await prisma.voiceDraft.findFirst({ where: { id: existing.id, userId } });
    if (current?.status === "CONFIRMED") {
      return { status: "already_confirmed" as const, resultRef: current.resultRef };
    }
    throw error;
  }
}

export async function cancelVoiceDraft(userId: string, draftId: string) {
  const now = new Date();
  const { prisma } = await voiceUser(userId);
  const result = await prisma.voiceDraft.updateMany({
    where: { id: draftId, userId, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "CANCELLED" },
  });
  if (result.count !== 1) {
    const draft = await prisma.voiceDraft.findFirst({ where: { id: draftId, userId } });
    if (!draft) throw new VoiceServiceError("Voice draft not found.", 404);
    throw new VoiceServiceError("This voice draft is no longer pending.", 409);
  }
}

export async function getBalanceForVoiceChoice(userId: string, customerId: string) {
  const { prisma } = await voiceUser(userId);
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, archived: false },
    select: { id: true, name: true },
  });
  if (!customer) throw new VoiceServiceError("Choose an active customer.", 404);
  const balance = await getCustomerBalance(prisma, customer.id);
  return {
    customerId: customer.id,
    customer: customer.name,
    balance: balance.toFixed(2),
    balanceLabel: balanceLabel(balance),
  };
}

export async function undoVoiceDraft(userId: string, draftId: string) {
  const { prisma } = await voiceUser(userId);
  const draft = await prisma.voiceDraft.findFirst({ where: { id: draftId, userId } });
  if (!draft) throw new VoiceServiceError("Voice draft not found.", 404);
  if (draft.status !== "CONFIRMED" || !draft.confirmedAt) {
    throw new VoiceServiceError("Only confirmed voice records can be undone.", 409);
  }
  const confirmedAt = draft.confirmedAt;
  if (Date.now() - confirmedAt.getTime() > 2 * 60_000) {
    throw new VoiceServiceError("The two-minute undo window has expired. Use the normal permission-controlled flow.", 409);
  }
  const action = draft.action as VoiceAction;
  const audit: unknown = JSON.parse(draft.auditData ?? "{}");
  const undoForm = z.object({ undo: z.unknown() }).safeParse(audit).data?.undo;

  await prisma.$transaction(async (transaction) => {
    const claim = await transaction.voiceDraft.updateMany({
      where: { id: draft.id, userId, status: "CONFIRMED", confirmedAt },
      data: { status: "UNDONE", undoneAt: new Date(), undoneById: userId },
    });
    if (claim.count !== 1) throw new VoiceServiceError("This voice record has already been undone.", 409);
    if (undoForm) return undoVoiceForm(transaction, draft, undoForm);

    if (action === "add_bill" || action === "add_credit") {
      const order = await transaction.order.findFirst({
        where: { voiceDraftId: draft.id, source: "voice" },
        include: { items: { include: { product: true } }, ledgerEntries: true },
      });
      if (!order || order.status !== "COMPLETED" || (order.userId !== userId) ||
          order.updatedAt > confirmedAt) {
        throw new VoiceServiceError("This order has changed and can no longer be undone.", 409);
      }
      for (const item of order.items) {
        if (!item.product.trackStock) continue;
        await transaction.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
        await transaction.stockMovement.create({
          data: {
            productId: item.productId,
            userId,
            type: "REFUND",
            quantity: item.quantity,
            reason: "Voice sale undone",
            note: `Undo voice order ${order.orderNumber}`,
            source: "voice",
            voiceDraftId: draft.id,
          },
        });
      }
      await returnMaterials(transaction, order.id, userId, `Undo voice order ${order.orderNumber}`);
      for (const entry of order.ledgerEntries.filter((candidate) => candidate.type === "CREDIT_SALE")) {
        await transaction.ledgerEntry.create({
          data: {
            customerId: entry.customerId,
            type: "VOID",
            amount: entry.amount.negated(),
            orderId: order.id,
            source: "voice",
            voiceDraftId: draft.id,
            createdById: userId,
          },
        });
      }
      await transaction.order.update({ where: { id: order.id }, data: { status: "VOIDED" } });
      return;
    }

    if (action === "add_expense") {
      const expense = await transaction.expense.findFirst({ where: { voiceDraftId: draft.id, source: "voice" } });
      if (!expense || expense.voidedAt || expense.updatedAt > confirmedAt || expense.createdById !== userId) {
        throw new VoiceServiceError("This expense has changed and can no longer be undone.", 409);
      }
      await transaction.expense.update({
        where: { id: expense.id },
        data: { voidedAt: new Date(), voidedById: userId },
      });
      return;
    }

    if (action === "receive_payment") {
      const payment = await transaction.customerPayment.findFirst({ where: { voiceDraftId: draft.id, source: "voice" } });
      if (!payment || payment.voidedAt || payment.createdById !== userId || payment.createdAt > confirmedAt) {
        throw new VoiceServiceError("This payment has changed and can no longer be undone.", 409);
      }
      await transaction.customerPayment.update({
        where: { id: payment.id },
        data: { voidedAt: new Date(), voidedById: userId },
      });
      await transaction.ledgerEntry.create({
        data: {
          customerId: payment.customerId,
          type: "VOID",
          amount: payment.amount,
          source: "voice",
          voiceDraftId: draft.id,
          createdById: userId,
        },
      });
      return;
    }

    if (action === "add_customer") {
      const customer = await transaction.customer.findFirst({
        where: { voiceDraftId: draft.id, source: "voice" },
      });
      if (!customer || customer.updatedAt > confirmedAt || customer.source !== "voice") {
        throw new VoiceServiceError("This customer has changed and can no longer be undone.", 409);
      }
      const [orders, payments, ledger] = await Promise.all([
        transaction.order.count({ where: { customerId: customer.id } }),
        transaction.customerPayment.count({ where: { customerId: customer.id } }),
        transaction.ledgerEntry.count({ where: { customerId: customer.id } }),
      ]);
      if (orders || payments || ledger) {
        throw new VoiceServiceError("This customer now has transactions and cannot be undone.", 409);
      }
      await transaction.customer.update({ where: { id: customer.id }, data: { archived: true } });
      return;
    }

    if (action === "add_product") {
      const productId = Number(draft.resultRef?.replace("product:", ""));
      const product = await transaction.product.findUnique({
        where: { id: productId },
        include: { _count: { select: { orderItems: true, purchaseItems: true, stockMovements: true } } },
      });
      if (!product || product.updatedAt > confirmedAt ||
          product._count.orderItems || product._count.purchaseItems || product._count.stockMovements) {
        throw new VoiceServiceError("This product has been used or changed and can no longer be undone.", 409);
      }
      await transaction.product.delete({ where: { id: product.id } });
      return;
    }

    if (action === "add_stock" || action === "remove_stock") {
      if (!await undoStockMovements(transaction, draft.id, userId)) throw new VoiceServiceError("This stock change can no longer be undone.", 409);
      return;
    }

    if (action === "update_price") {
      const prices = priceAuditSchema.safeParse(audit);
      if (!prices.success) throw new VoiceServiceError("This price change can no longer be undone.", 409);
      // Newest first, in case one command changed the same product twice.
      for (const change of prices.data.previousPrices.reverse()) {
        const updated = await transaction.product.updateMany({
          where: { id: change.productId, price: change.after },
          data: { price: change.before },
        });
        if (updated.count !== 1) throw new VoiceServiceError("This price has changed again and can no longer be undone.", 409);
      }
      return;
    }
    throw new VoiceServiceError("This voice action cannot be undone.", 409);
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => { throw asVoiceError(error); });
}
