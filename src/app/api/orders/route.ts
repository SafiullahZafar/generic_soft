import { requireRole } from "@/lib/auth";
import { errorResponse, saleInput } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import { createOrder } from "@/server/services/order-service";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  const { searchParams } = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 50));
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const search = searchParams.get("search")?.trim();
  const status = searchParams.get("status");
  const where: Prisma.OrderWhereInput = {};
  if (status === "COMPLETED" || status === "REFUNDED") where.status = status;
  if (search) {
    where.OR = [
      { orderNumber: { contains: search } },
      { items: { some: { productName: { contains: search } } } },
    ];
  }
  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: "desc" },
        include: {
          items: true,
          user: { select: { id: true, name: true, email: true } },
          customer: { select: { id: true, name: true } },
        },
    }),
    prisma.order.count({ where }),
  ]);
  return Response.json({ orders, totalCount });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Sales");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = saleInput.parse(await request.json());
    const order = await prisma.$transaction(
      (transaction) => createOrder(transaction, input, authorization.session.userId),
      { isolationLevel: "Serializable" },
    );
    return Response.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Not enough stock") ||
      error.message.startsWith("Inventory changed") ||
      error.message.startsWith("One or more products") ||
      error.message.startsWith("Discount must") ||
      error.message.startsWith("Quantity for") ||
      error.message.toLowerCase().includes("customer")
    )) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
