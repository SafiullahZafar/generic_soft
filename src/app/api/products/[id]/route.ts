import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, productInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return Response.json({ error: "Invalid product id." }, { status: 400 });
    const input = productInput.parse(await request.json());
    const product = await prisma.$transaction(async (transaction) => {
      const category = await transaction.category.upsert({ where: { name: input.category }, create: { name: input.category }, update: {} });
      return transaction.product.update({
        where: { id: productId },
        data: {
          sku: input.sku, name: input.name, description: input.description, image: input.image,
          price: input.price, costPrice: input.costPrice, reorderLevel: input.reorderLevel, categoryId: category.id,
        },
        include: { category: true },
      });
    });
    return Response.json({ product });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const productId = Number(id);
    if (!Number.isInteger(productId) || productId <= 0) return Response.json({ error: "Invalid product id." }, { status: 400 });
    const product = await prisma.product.update({ where: { id: productId }, data: { isActive: false } });
    return Response.json({ product });
  } catch (error) {
    return errorResponse(error);
  }
}
