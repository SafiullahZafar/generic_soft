import { z } from "zod";

export const productInput = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(2000).optional(),
  image: z.string().max(500).optional(),
  price: z.coerce.number().finite().positive().max(99999999),
  costPrice: z.coerce.number().finite().nonnegative().max(99999999).optional(),
  stock: z.coerce.number().int().nonnegative().max(10000000),
  reorderLevel: z.coerce.number().int().nonnegative().max(10000000).default(5),
  category: z.string().trim().min(1).max(80),
});

export const productCategoryInput = z.object({
  name: z.string().trim().min(1).max(80),
});

export const userInput = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(200),
  role: z.enum(["ADMIN", "MANAGER", "CASHIER"]),
});

export const saleInput = z.object({
  paymentMethod: z.enum(["CASH", "CARD"]),
  discount: z.coerce.number().finite().nonnegative().default(0),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive().max(10000),
  })).min(1).max(100),
}).superRefine((sale, context) => {
  const ids = sale.items.map((item) => item.productId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", message: "Each product may only appear once per sale.", path: ["items"] });
  }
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
  quantity: z.coerce.number().int().positive().max(1000000),
  reason: z.enum(["DAMAGED", "EXPIRED", "LOST", "CORRECTION"]),
  note: z.string().trim().max(500).optional(),
});

export const purchaseInput = z.object({
  invoiceNumber: z.string().trim().min(1).max(80),
  supplierId: z.coerce.number().int().positive(),
  date: z.coerce.date(),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive().max(1000000),
    costPrice: z.coerce.number().finite().positive().max(99999999),
  })).min(1).max(200),
  amountPaid: z.coerce.number().finite().nonnegative().default(0),
  paymentMethod: z.enum(["CASH", "CARD"]).optional(),
}).superRefine((input, context) => {
  if (input.amountPaid > 0 && !input.paymentMethod) {
    context.addIssue({ code: "custom", path: ["paymentMethod"], message: "Choose how the initial payment was made." });
  }
  if (new Set(input.items.map((item) => item.productId)).size !== input.items.length) {
    context.addIssue({ code: "custom", path: ["items"], message: "Each product may only appear once per purchase." });
  }
});

export const supplierPaymentInput = z.object({
  amount: z.coerce.number().finite().positive().max(99999999),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "OTHER"]),
  purchaseId: z.string().optional(),
  note: z.string().trim().max(500).optional(),
  paidAt: z.coerce.date().optional(),
});

export const expenseInput = z.object({
  date: z.coerce.date(),
  categoryId: z.coerce.number().int().positive(),
  amount: z.coerce.number().finite().positive().max(99999999),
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
});

export const logoDataUrlPattern = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i;

export const settingsInput = z.object({
  businessName: z.string().trim().min(1).max(160),
  address: z.string().trim().max(2000).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  currency: z.string().trim().length(3).transform((value) => value.toUpperCase()),
  taxRate: z.coerce.number().finite().min(0).max(100),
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
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = error.code;
    if (code === "P2002") return Response.json({ error: "A record with that unique value already exists." }, { status: 409 });
    if (code === "P2003") return Response.json({ error: "This record is in use and cannot be changed or deleted." }, { status: 409 });
    if (code === "P2025") return Response.json({ error: "The requested record was not found." }, { status: 404 });
  }
  console.error(error);
  return Response.json({ error: "An unexpected server error occurred." }, { status: 500 });
}
