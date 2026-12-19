import { z } from "zod";

export const productInput = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(2000).optional(),
  image: z.string().max(500).optional(),
  price: z.coerce.number().finite().positive().max(99999999),
  costPrice: z.coerce.number().finite().nonnegative().max(99999999).optional(),
  stock: z.coerce.number().int().nonnegative().max(10000000),
  category: z.string().trim().min(1).max(80),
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

export function errorResponse(error: unknown) {
  if (error instanceof z.ZodError) {
    return Response.json({ error: "Invalid input.", details: error.flatten() }, { status: 400 });
  }
  console.error(error);
  return Response.json({ error: "An unexpected server error occurred." }, { status: 500 });
}
