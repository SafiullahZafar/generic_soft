import type { Prisma } from "@prisma/client";
import type { productInput } from "@/lib/validation";
import type { z } from "zod";
import { aliasRows } from "@/server/services/aliases";

export async function createProduct(transaction: Prisma.TransactionClient, input: z.infer<typeof productInput>) {
  const category = await transaction.category.upsert({ where: { name: input.category }, create: { name: input.category }, update: {} });
  return transaction.product.create({
    data: {
      sku: input.sku,
      name: input.name,
      description: input.description,
      image: input.image,
      price: input.price,
      costPrice: input.costPrice,
      stock: input.stock,
      reorderLevel: input.reorderLevel,
      unit: input.unit,
      categoryId: category.id,
      aliases: { create: aliasRows(input.aliases) },
    },
    include: { category: true, aliases: true },
  });
}
