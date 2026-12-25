import { requireRole } from "@/lib/auth";
import { aliasesInput, errorResponse } from "@/lib/validation";
import { aliasRows } from "@/server/services/aliases";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products", "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const productId = Number((await context.params).id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return Response.json({ error: "Invalid product id." }, { status: 400 });
    }
    const { aliases } = aliasesInput.parse(await request.json());
    const product = await prisma.$transaction(async (transaction) => {
      const current = await transaction.product.findUnique({ where: { id: productId } });
      if (!current) throw new Error("Product not found.");
      if (current.isSystem) throw new Error("System product aliases cannot be edited.");
      return transaction.product.update({
        where: { id: productId },
        data: { aliases: { deleteMany: {}, create: aliasRows(aliases) } },
        include: { aliases: true },
      });
    });
    return Response.json({ product });
  } catch (error) {
    if (error instanceof Error && error.message === "Product not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message === "System product aliases cannot be edited.") {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
