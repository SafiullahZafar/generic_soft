import { requireRole } from "@/lib/auth";
import { errorResponse, supplierInput } from "@/lib/validation";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Suppliers", "Purchases");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { isActive: true },
      include: { _count: { select: { purchases: true } } },
      orderBy: { name: "asc" },
    });
    return Response.json({ suppliers });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Suppliers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = supplierInput.parse(await request.json());
    const supplier = await prisma.supplier.create({ data: input });
    return Response.json({ supplier }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
