import { z } from "zod";
import { Prisma } from "@prisma/client";
import { UserError } from "./user-error";
import { voiceFormValuesSchema } from "./voice-form";

const decimalString = z.union([
  z.string().trim().min(1),
  z.number().finite().transform((value) => String(value)),
]).pipe(z.string().regex(/^\d+(?:\.\d+)?$/));

export const moneyInput = decimalString
  .pipe(z.string().regex(/^\d+(?:\.\d{1,2})?$/))
  .transform((value) => new Prisma.Decimal(value));

export const quantityInput = decimalString
  .pipe(z.string().regex(/^\d+(?:\.\d{1,3})?$/))
  .transform((value) => new Prisma.Decimal(value));

const boundedMoneyInput = moneyInput.refine((value) => value.lte("99999999.99"), "Amount is too large.");
const boundedQuantityInput = quantityInput.refine((value) => value.lte("999999999.999"), "Quantity is too large.");

export const productInput = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(2000).optional(),
  image: z.string().max(500).optional(),
  price: boundedMoneyInput.refine((value) => value.isPositive(), "Price must be greater than zero."),
  costPrice: boundedMoneyInput.optional(),
  stock: boundedQuantityInput,
  reorderLevel: boundedQuantityInput.default(new Prisma.Decimal(5)),
  unit: z.enum(["KG", "PIECE", "LITER"]).default("PIECE"),
  aliases: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
  category: z.string().trim().min(1).max(80),
}).superRefine((product, context) => {
  if (product.unit === "PIECE" && (!product.stock.isInteger() || !product.reorderLevel.isInteger())) {
    context.addIssue({ code: "custom", path: ["stock"], message: "Piece stock and reorder levels must be whole numbers." });
  }
});

const materialQuantity = decimalString
  .pipe(z.string().regex(/^\d+(?:\.\d{1,4})?$/, "Use no more than 4 decimals."))
  .transform((value) => new Prisma.Decimal(value))
  .refine((value) => value.lte("99999999"), "Quantity is too large.");
const positiveMaterialQuantity = materialQuantity.refine((value) => value.gt(0), "Quantity must be greater than zero.");

export const materialInput = z.object({
  name: z.string().trim().min(1).max(160),
  unit: z.enum(["KG", "PIECE", "LITER"]),
  reorderLevel: materialQuantity.default(new Prisma.Decimal(0)),
  /** What is in the kitchen already, and what was paid for it. */
  quantity: materialQuantity.optional(),
  total: boundedMoneyInput.optional(),
}).refine((input) => !input.quantity?.gt(0) || input.total?.gt(0), { path: ["total"], message: "Enter what you paid for it." });

export const materialUpdateInput = z.object({ name: z.string().trim().min(1).max(160), reorderLevel: materialQuantity });

export const materialBuyInput = z.object({
  date: z.coerce.date(),
  note: z.string().trim().max(300).optional(),
  items: z.array(z.object({
    materialId: z.number().int().positive(),
    quantity: positiveMaterialQuantity,
    total: boundedMoneyInput.refine((value) => value.gt(0), "Enter what you paid."),
  })).min(1).max(100),
}).refine((input) => new Set(input.items.map((item) => item.materialId)).size === input.items.length, {
  path: ["items"], message: "Each raw material may only appear once.",
});

export const materialEntryInput = z.object({
  /** WASTE: the amount thrown away. COUNT: the amount that is really there. */
  type: z.enum(["WASTE", "COUNT"]),
  quantity: materialQuantity,
  note: z.string().trim().max(300).optional(),
});

export const dishInput = z.object({
  name: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(80),
  price: boundedMoneyInput.refine((value) => value.gt(0), "Price must be greater than zero."),
  makes: boundedQuantityInput.refine((value) => value.gt(0), "Enter how many the recipe makes."),
  ingredients: z.array(z.object({
    materialId: z.number().int().positive(),
    /** Only a shop that learns the average may leave it out. */
    quantity: positiveMaterialQuantity.optional(),
    /** How much it takes compared with other dishes of the same material. */
    share: boundedQuantityInput.refine((value) => value.gt(0) && value.lte(100), "Choose how much this dish takes.").optional(),
  })).min(1).max(60),
}).refine((input) => new Set(input.ingredients.map((item) => item.materialId)).size === input.ingredients.length, {
  path: ["ingredients"], message: "Each raw material may only appear once.",
});

export const photoDataUrlPattern = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
export const productPhotoInput = z.object({
  photo: z.string().max(400_000, "The photo is too large.").regex(photoDataUrlPattern, "Choose a PNG, JPEG or WebP photo."),
});

export const productCategoryInput = z.object({
  name: z.string().trim().min(1).max(80),
});

export const aliasesInput = z.object({
  aliases: z.array(z.string().trim().min(1).max(160)).max(30),
});

export const userInput = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(200),
  role: z.enum(["ADMIN", "MANAGER", "CASHIER"]),
});

export const saleInput = z.object({
  paymentMethod: z.enum(["CASH", "CARD", "CREDIT"]),
  discount: boundedMoneyInput.default(new Prisma.Decimal(0)),
  customerId: z.string().trim().min(1).max(191).optional(),
  paidAmount: boundedMoneyInput.default(new Prisma.Decimal(0)),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    quantity: boundedQuantityInput.refine((value) => value.isPositive() && value.lte(10000), "Quantity must be positive and no greater than 10000."),
  })).min(1).max(100),
}).superRefine((sale, context) => {
  const ids = sale.items.map((item) => item.productId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", message: "Each product may only appear once per sale.", path: ["items"] });
  }
  if (sale.paymentMethod === "CREDIT" && !sale.customerId) {
    context.addIssue({ code: "custom", message: "Choose a customer for a credit sale.", path: ["customerId"] });
  }
  if (sale.paymentMethod !== "CREDIT" && !sale.paidAmount.isZero()) {
    context.addIssue({ code: "custom", message: "An amount received now is only valid for a credit sale.", path: ["paidAmount"] });
  }
});

const customerFields = {
  name: z.string().trim().min(1).max(160),
  phone: z.string().trim().max(40).optional().nullable(),
  aliases: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
};

export const customerCreateInput = z.object({
  ...customerFields,
  openingBalance: boundedMoneyInput.default(new Prisma.Decimal(0)),
});

export const customerUpdateInput = z.object(customerFields);

export const customerArchiveInput = z.object({
  archived: z.boolean(),
});

export const customerPaymentInput = z.object({
  amount: boundedMoneyInput.refine((value) => value.isPositive(), "Amount must be greater than zero."),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "OTHER"]),
  note: z.string().trim().max(500).optional(),
});

const voiceActionSchema = z.enum([
  "add_bill",
  "add_expense",
  "add_credit",
  "receive_payment",
  "add_customer",
  "add_product",
  "add_stock",
  "remove_stock",
  "update_price",
  "check_stock",
  "check_balance",
  "daily_summary",
  "print_bill",
  "buy",
  "set_stock",
  "add_recipe",
  "add_material",
  "refund_bill",
  "add_supplier",
  "pay_supplier",
  "receive_purchase",
  "add_category",
  "delete",
  "change",
  "report",
  "open_page",
  "unknown",
]);

/** One task of a command. "Sell 3 cola, add 5 and print the bill" is three of them. */
export const voiceStepSchema = z.object({
  action: voiceActionSchema,
  amount: decimalString.nullable().optional(),
  customer: z.string().trim().max(160).nullable().optional(),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(160),
    quantity: decimalString.nullable().optional(),
    unit: z.string().trim().min(1).max(24).nullable().optional(),
    price: decimalString.nullable().optional(),
    cost_price: decimalString.nullable().optional(),
    total: decimalString.nullable().optional(),
  })).max(100).default([]),
  name: z.string().trim().max(200).nullable().optional(),
  kind: z.string().trim().max(200).nullable().optional(),
  field: z.string().trim().max(200).nullable().optional(),
  value: z.string().trim().max(200).nullable().optional(),
  count: decimalString.nullable().optional(),
  discount: z.string().trim().max(200).nullable().optional(),
  payment: z.enum(["card", "credit"]).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  date: z.string().max(80).nullable().optional(),
  language: z.string().max(16).optional(),
  confidence: z.number().finite().min(0).max(1).optional(),
  needs_review: z.boolean().default(false),
  confirm_text: z.string().trim().max(1000).default("Please review and confirm."),
});

export const voiceBrainResponseSchema = z.object({
  provider: z.string().max(120).optional(),
  result: voiceStepSchema,
  more: z.array(voiceStepSchema).max(10).default([]),
  transcript: z.string().max(2000).optional(),
  stt_provider: z.string().max(120).nullable().optional(),
  llm_provider: z.string().max(120).nullable().optional(),
});

export const voiceLanguageSchema = z.enum(["en", "ur"]).catch("en");

export const voiceCommandTextSchema = z.object({
  text: z.string().trim().min(1).max(500),
  replyLanguage: voiceLanguageSchema,
});

export const voiceNextStepSchema = z.object({ step: voiceStepSchema });

export const voiceSpeakInputSchema = z.object({
  text: z.string().trim().min(1).max(200),
});

export const voiceDraftIdSchema = z.object({
  draftId: z.string().uuid(),
});

export const voiceReadChoiceSchema = z.object({
  action: z.literal("check_balance"),
  customerId: z.string().trim().min(1).max(191),
});

export const voiceConfirmInputSchema = z.object({
  draftId: z.string().uuid(),
  choices: z.object({
    customerId: z.string().trim().min(1).max(191).optional(),
    createCustomerName: z.string().trim().min(1).max(160).optional(),
    amount: boundedMoneyInput.optional(),
    note: z.string().trim().max(500).optional(),
    date: z.string().datetime().optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    reviewed: z.boolean().optional(),
    discount: z.string().trim().max(20).optional(),
    form: voiceFormValuesSchema.optional(),
    product: z.object({
      name: z.string().trim().min(1).max(160),
      category: z.string().trim().min(1).max(80),
      price: boundedMoneyInput,
      costPrice: boundedMoneyInput.optional(),
      stock: boundedQuantityInput,
      unit: z.enum(["KG", "PIECE", "LITER"]),
    }).optional(),
    items: z.array(z.object({
      productId: z.coerce.number().int().positive(),
      quantity: boundedQuantityInput.refine((value) => value.gt(0) && value.lte(10000), "Quantity must be positive and no greater than 10000."),
      unit: z.string().trim().min(1).max(24).optional(),
      unitPrice: boundedMoneyInput.optional(),
    })).max(100).optional(),
  }).optional().default({}),
});

export const supplierInput = z.object({
  name: z.string().trim().min(1).max(160),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(254).optional().nullable().or(z.literal("")),
  address: z.string().trim().max(2000).optional().nullable(),
});

export const stockAdjustmentInput = z.object({
  productId: z.coerce.number().int().positive(),
  direction: z.enum(["ADD", "REMOVE"]),
  quantity: boundedQuantityInput.refine((value) => value.isPositive() && value.lte(1000000), "Quantity must be positive and no greater than 1000000."),
  reason: z.enum(["DAMAGED", "EXPIRED", "LOST", "CORRECTION"]),
  note: z.string().trim().max(500).optional(),
});

export const purchaseInput = z.object({
  invoiceNumber: z.string().trim().min(1).max(80),
  supplierId: z.coerce.number().int().positive(),
  date: z.coerce.date(),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    quantity: boundedQuantityInput.refine((value) => value.isPositive() && value.lte(1000000), "Quantity must be positive and no greater than 1000000."),
    costPrice: boundedMoneyInput.refine((value) => value.isPositive(), "Cost price must be greater than zero."),
  })).min(1).max(200),
  amountPaid: boundedMoneyInput.default(new Prisma.Decimal(0)),
  paymentMethod: z.enum(["CASH", "CARD"]).optional(),
}).superRefine((input, context) => {
  if (input.amountPaid.gt(0) && !input.paymentMethod) {
    context.addIssue({ code: "custom", path: ["paymentMethod"], message: "Choose how the initial payment was made." });
  }
  if (new Set(input.items.map((item) => item.productId)).size !== input.items.length) {
    context.addIssue({ code: "custom", path: ["items"], message: "Each product may only appear once per purchase." });
  }
});

export const supplierPaymentInput = z.object({
  amount: boundedMoneyInput.refine((value) => value.isPositive(), "Amount must be greater than zero."),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "OTHER"]),
  purchaseId: z.string().optional(),
  note: z.string().trim().max(500).optional(),
  paidAt: z.coerce.date().optional(),
});

export const expenseInput = z.object({
  date: z.coerce.date(),
  categoryId: z.coerce.number().int().positive(),
  amount: boundedMoneyInput.refine((value) => value.isPositive(), "Amount must be greater than zero."),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "OTHER"]),
  description: z.string().trim().min(1).max(300),
  receiptUrl: z.string().max(2_500_000).optional().nullable(),
  recurring: z.boolean().default(false),
  dayOfMonth: z.coerce.number().int().min(1).max(31).optional(),
}).superRefine((input, context) => {
  if (input.recurring && !input.dayOfMonth) {
    context.addIssue({ code: "custom", path: ["dayOfMonth"], message: "Choose a monthly billing day." });
  }
});

export const expenseCategoryInput = z.object({
  name: z.string().trim().min(1).max(80),
  aliases: z.array(z.string().trim().min(1).max(160)).max(30).default([]),
});

export const logoDataUrlPattern = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i;

export const settingsInput = z.object({
  businessName: z.string().trim().min(1).max(160),
  address: z.string().trim().max(2000).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  currency: z.string().trim().length(3).transform((value) => value.toUpperCase()),
  taxRate: decimalString.pipe(z.string().regex(/^\d+(?:\.\d{1,2})?$/)).transform((value) => new Prisma.Decimal(value))
    .refine((value) => value.gte(0) && value.lte(100), "Tax rate must be between zero and 100."),
  logoUrl: z.string().max(2_500_000).optional().nullable(),
}).superRefine((settings, context) => {
  if (settings.logoUrl && !logoDataUrlPattern.test(settings.logoUrl)) {
    context.addIssue({ code: "custom", path: ["logoUrl"], message: "Logo must be a PNG, JPEG, WebP, GIF, or AVIF image." });
  }
});

export function errorResponse(error: unknown) {
  if (error instanceof z.ZodError) {
    return Response.json({ error: "Invalid input.", details: error.flatten() }, { status: 400 });
  }
  if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    if (code === "P2002") return Response.json({ error: "A record with that unique value already exists." }, { status: 409 });
    if (code === "P2003") return Response.json({ error: "This record is in use and cannot be changed or deleted." }, { status: 409 });
    if (code === "P2025") return Response.json({ error: "The requested record was not found." }, { status: 404 });
  }
  console.error(error);
  return Response.json({ error: "An unexpected server error occurred." }, { status: 500 });
}
