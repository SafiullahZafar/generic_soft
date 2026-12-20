import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, productCategoryInput } from "@/lib/validation";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const categories = await prisma.category.findMany({
      where: search ? { name: { contains: search } } : {},
      include: { _count: { select: { products: true } } },
      orderBy: { name: "asc" },
    });
    return Response.json({ categories });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = productCategoryInput.parse(await request.json());
    const category = await prisma.category.create({ data: input });
    return Response.json({ category }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
