import { requireRole } from "@/lib/auth";
import { errorResponse, productInput } from "@/lib/validation";
import { presentProduct, recipeInclude } from "@/server/services/material-service";
import { createProduct } from "@/server/services/product-service";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim();
  const category = searchParams.get("category")?.trim();
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      isSystem: false,
      ...(search ? { name: { contains: search } } : {}),
      ...(category ? { category: { name: category } } : {}),
    },
    include: { category: true, aliases: true, ...recipeInclude },
    orderBy: { name: "asc" },
  });
  return Response.json({ products: products.map(presentProduct) });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = productInput.parse(await request.json());
    const product = await prisma.$transaction((transaction) => createProduct(transaction, input));
    return Response.json({ product }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
