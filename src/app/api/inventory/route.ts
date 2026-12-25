import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { presentProduct, recipeInclude } from "@/server/services/material-service";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Inventory");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const [products, movements] = await Promise.all([
      prisma.product.findMany({
        where: { isActive: true, isSystem: false },
        include: { category: true, aliases: true, ...recipeInclude },
        orderBy: { name: "asc" },
      }),
      prisma.stockMovement.findMany({
        where: { product: { isSystem: false } },
        take: 100,
        orderBy: { createdAt: "desc" },
        include: { product: { select: { id: true, name: true, sku: true } }, user: { select: { name: true } } },
      }),
    ]);
    return Response.json({ products: products.map(presentProduct), movements });
  } catch (error) {
    return errorResponse(error);
  }
}
