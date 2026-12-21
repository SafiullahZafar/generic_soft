import "server-only";

import { Prisma, type Prisma as PrismaTypes } from "@prisma/client";
import { z } from "zod";
import {
  customerCreateInput,
  customerPaymentInput,
  expenseInput,
  saleInput,
  voiceBrainResponseSchema,
  voiceConfirmInputSchema,
} from "@/lib/validation";
import { decimal, money } from "@/lib/decimal-math";
import { createCustomer, createCustomerPayment, getCustomerBalance } from "@/server/services/customer-service";
import { createExpense } from "@/server/services/expense-service";
import { createOrder, type OrderLineOverride } from "@/server/services/order-service";
import { isValidBaseQuantity, normalizeQuantity, type InputUnit } from "@/server/services/quantity-units";
import { normalizeText } from "@/server/services/normalize-text";
import { resolveVoiceEntities } from "@/server/voice/resolve";
import { voiceAmountLimit, voiceRateLimit, VoiceGatewayError } from "@/server/voice/gateway";
import { prisma } from "@/lib/prisma";
import type { AppRole } from "@/lib/auth";

type VoiceAction = z.infer<typeof voiceBrainResponseSchema>["result"]["action"];
type CommandResult = z.infer<typeof voiceBrainResponseSchema>["result"];
type ConfirmChoices = z.infer<typeof voiceConfirmInputSchema>["choices"];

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
});

export class VoiceServiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "VoiceServiceError";
  }
}

function configuredAmountLimit() {
  try {
    return voiceAmountLimit();
  } catch (error) {
    if (error instanceof VoiceGatewayError) throw new VoiceServiceError(error.message, error.status);
    throw error;
  }
}

function configuredRateLimit(name: "VOICE_MAX_PER_MINUTE" | "VOICE_MAX_PER_HOUR", fallback: number) {
  try {
    return voiceRateLimit(name, fallback);
  } catch (error) {
    if (error instanceof VoiceGatewayError) throw new VoiceServiceError(error.message, error.status);
    throw error;
  }
}

function actionAllowed(role: AppRole, action: VoiceAction) {
  if (role !== "CASHIER") return true;
  return ["add_bill", "add_credit", "receive_payment", "check_balance", "daily_summary"].includes(action);
}

function assertActionAllowed(role: AppRole, action: VoiceAction) {
  if (!actionAllowed(role, action)) {
    throw new VoiceServiceError("Your role cannot use voice for this action.", 403);
  }
}

function checkAmount(value: string | null | undefined, field: string) {
  if (value === null || value === undefined) return;
  const amount = decimal(value);
  if (!amount.isPositive() || amount.gt(configuredAmountLimit())) {
    throw new VoiceServiceError(`${field} must be greater than zero and within the configured voice amount limit.`, 422);
  }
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
    (result.confidence !== undefined && result.confidence < 0.7) ||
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

export async function enforceVoiceRateLimit(userId: string) {
  const now = new Date();
  const minuteAgo = new Date(now.getTime() - 60_000);
  const hourAgo = new Date(now.getTime() - 3_600_000);
  await prisma.$transaction(async (transaction) => {
    const [requestMinute, requestHour, draftMinute, draftHour] = await Promise.all([
      transaction.voiceRequestLog.count({ where: { userId, createdAt: { gte: minuteAgo } } }),
      transaction.voiceRequestLog.count({ where: { userId, createdAt: { gte: hourAgo } } }),
      transaction.voiceDraft.count({ where: { userId, createdAt: { gte: minuteAgo } } }),
      transaction.voiceDraft.count({ where: { userId, createdAt: { gte: hourAgo } } }),
    ]);
    if (requestMinute >= configuredRateLimit("VOICE_MAX_PER_MINUTE", 6) ||
        requestHour >= configuredRateLimit("VOICE_MAX_PER_HOUR", 120) ||
        draftMinute >= configuredRateLimit("VOICE_MAX_PER_MINUTE", 6) ||
        draftHour >= configuredRateLimit("VOICE_MAX_PER_HOUR", 120)) {
      throw new VoiceServiceError("Too many voice requests. Please wait a moment and try again.", 429);
    }
    await transaction.voiceRequestLog.create({ data: { userId } });
  }, { isolationLevel: "Serializable" });
}

function readOnlyResponse(
  action: "check_balance" | "daily_summary",
  transcript: string | undefined,
  data: Record<string, unknown>,
) {
  return {
    draftId: null,
    action,
    fields: data,
    confirm_text: action === "daily_summary" ? "Here is today's summary." : "Here is the customer balance.",
    needs_review: false,
    ambiguities: {},
    transcript,
    readOnly: true,
  };
}

export async function createVoiceCommand(
  userId: string,
  role: AppRole,
  rawResponse: unknown,
) {
  const response = voiceBrainResponseSchema.parse(rawResponse);
  const result = response.result;
  assertActionAllowed(role, result.action);
  if (result.action === "unknown") {
    throw new VoiceServiceError("I couldn't identify that request. Please try again or type it instead.", 422);
  }
  checkAmount(result.amount, "Amount");
  for (const item of result.items) {
    const quantity = decimal(item.quantity);
    if (!quantity.isPositive() || quantity.gt(1000)) {
      throw new VoiceServiceError("Each item quantity must be greater than zero and no more than 1000.", 422);
    }
    checkAmount(item.price, "Item price");
  }

  const resolution = await resolveVoiceEntities(prisma, result);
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
        balanceLabel: balance.isPositive() ? "Due" : balance.isNegative() ? "Advance" : "Settled",
      });
    }
    return {
      ...readOnlyResponse("check_balance", response.transcript, {}),
      needs_review: true,
      ambiguities: { customer: resolution.customer.candidates },
    };
  }

  const needsReview = buildNeedsReview(result, resolution);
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
      category: resolution.category,
      categoryCandidates: resolution.category?.candidates ?? [],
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

async function createVoiceRecords(
  transaction: PrismaTypes.TransactionClient,
  draft: { id: string; userId: string; action: string },
  payload: z.infer<typeof storedPayloadSchema>,
  choices: ConfirmChoices,
) {
  const result = payload.result;
  const action = draft.action as VoiceAction;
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
      openingBalance: amount ?? "0",
      aliases: [],
    });
    const customer = await createCustomer(transaction, input, draft.userId, "voice", draft.id);
    return { resultRef: `customer:${customer.id}`, recordId: customer.id };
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
    return { resultRef: `expense:${expense.id}`, recordId: expense.id };
  }

  if (action === "receive_payment") {
    if (!customerId) throw new VoiceServiceError("Choose the customer before recording payment.", 422);
    if (!amount) throw new VoiceServiceError("Enter the payment amount before saving.", 422);
    const input = customerPaymentInput.parse({ amount, method: "CASH", note });
    const payment = await createCustomerPayment(transaction, customerId, input, draft.userId, "voice", draft.id);
    return { resultRef: `payment:${payment.id}`, recordId: payment.id };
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
    const productId = itemChoice?.productId ?? item.resolvedProductId;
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
    const product = await transaction.product.findFirst({
      where: { id: productId, isActive: true },
      include: { aliases: { select: { normalizedAlias: true } } },
    });
    if (!product || (product.isSystem && product.sku !== "SYSTEM-QUICK-SALE")) {
      throw new VoiceServiceError("That product is unavailable for voice sales.", 422);
    }
    const requestedUnit = itemChoice?.unit ?? item.inputUnit;
    const normalizedUnit = normalizeText(requestedUnit);
    const unitAliases: Record<string, InputUnit> = {
      kg: "KG", kilogram: "KG", kilograms: "KG", kilo: "KG",
      gram: "GRAM", grams: "GRAM", g: "GRAM",
      piece: "PIECE", pieces: "PIECE", pcs: "PIECE", item: "PIECE", items: "PIECE",
      dozen: "DOZEN", dozens: "DOZEN", doz: "DOZEN",
      liter: "LITER", litre: "LITER", liters: "LITER", l: "LITER",
    };
    const fromUnit = unitAliases[normalizedUnit];
    if (!fromUnit) throw new VoiceServiceError(`Choose a supported unit for ${item.name}.`, 422);
    const quantity = normalizeQuantity(itemChoice?.quantity ?? item.quantity, fromUnit, product.unit);
    if (!isValidBaseQuantity(quantity, product.unit)) {
      throw new VoiceServiceError(`Quantity for ${product.name} is not valid for its base unit.`, 422);
    }
    if (item.needsUnitChoice && !itemChoice?.unit) {
      throw new VoiceServiceError(`Confirm the unit for ${item.name} before saving.`, 422);
    }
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
    if (!unitPrice.isPositive() || unitPrice.gt(configuredAmountLimit())) {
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
  const sale = saleInput.parse({
    paymentMethod: action === "add_credit" ? "CREDIT" : "CASH",
    customerId: customerId ?? undefined,
    paidAmount: "0",
    discount: "0",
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
  return { resultRef: `order:${order.id}`, recordId: order.id };
}

export async function confirmVoiceDraft(
  userId: string,
  role: AppRole,
  input: z.infer<typeof voiceConfirmInputSchema>,
) {
  const now = new Date();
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
  assertActionAllowed(role, existing.action as VoiceAction);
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
      const created = await createVoiceRecords(transaction, existing, payload, input.choices);
      await transaction.voiceDraft.update({
        where: { id: existing.id },
        data: {
          confirmedAt: new Date(),
          resultRef: created.resultRef,
          auditData: JSON.stringify({ editedFields: input.choices ?? {} }),
        },
      });
      return { status: "confirmed" as const, resultRef: created.resultRef, recordId: created.recordId };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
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

export async function getBalanceForVoiceChoice(customerId: string) {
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
    balanceLabel: balance.isPositive() ? "Due" : balance.isNegative() ? "Advance" : "Settled",
  };
}

export async function undoVoiceDraft(userId: string, draftId: string) {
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

  await prisma.$transaction(async (transaction) => {
    const claim = await transaction.voiceDraft.updateMany({
      where: { id: draft.id, userId, status: "CONFIRMED", confirmedAt },
      data: { status: "UNDONE", undoneAt: new Date(), undoneById: userId },
    });
    if (claim.count !== 1) throw new VoiceServiceError("This voice record has already been undone.", 409);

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
    throw new VoiceServiceError("This read-only voice action has no undo operation.", 409);
  }, { isolationLevel: "Serializable" });
}
