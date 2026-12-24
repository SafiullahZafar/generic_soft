import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, productInput } from "@/lib/validation";
import { createProduct } from "@/server/services/product-service";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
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
    include: { category: true, aliases: true },
    orderBy: { name: "asc" },
  });
  return Response.json({ products });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = productInput.parse(await request.json());
    const product = await prisma.$transaction((transaction) => createProduct(transaction, input));
    return Response.json({ product }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
