import { requireRole } from "@/lib/auth";
import { errorResponse, productInput } from "@/lib/validation";
import { presentProduct, recipeInclude } from "@/server/services/material-service";
import { aliasRows } from "@/server/services/aliases";
import { findOrCreateCategory } from "@/server/services/product-service";
import { deleteProduct } from "@/server/services/delete-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return Response.json({ error: "Invalid product id." }, { status: 400 });
    const input = productInput.parse(await request.json());
    const product = await prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findUnique({ where: { id: productId }, select: { unit: true, isSystem: true, madeToOrder: true } });
      if (!current) throw new Error("Product not found.");
      if (current.isSystem) throw new Error("System products cannot be edited.");
      if (current.unit !== input.unit) throw new Error("A product's base unit cannot be changed after creation.");
      const category = await findOrCreateCategory(transaction, input.category);
      return transaction.product.update({
        where: { id: productId },
        data: {
          sku: input.sku, name: input.name, description: input.description, image: input.image,
          price: input.price, costPrice: current.madeToOrder ? null : input.costPrice, reorderLevel: input.reorderLevel, unit: input.unit, categoryId: category.id,
          aliases: { deleteMany: {}, create: aliasRows(input.aliases) },
        },
        include: { category: true, aliases: true, ...recipeInclude },
      });
    });
    return Response.json({ product: presentProduct(product) });
  } catch (error) {
    if (error instanceof Error && error.message === "A product's base unit cannot be changed after creation.") {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message === "System products cannot be edited.") {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return Response.json({ error: "Invalid product id." }, { status: 400 });
    await prisma.$transaction((transaction) => deleteProduct(transaction, productId));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
