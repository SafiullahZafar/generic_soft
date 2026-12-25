import { requireRole } from "@/lib/auth";
import { customerCreateInput, errorResponse } from "@/lib/validation";
import { Prisma } from "@prisma/client";
import { createCustomer, getCustomerBalance } from "@/server/services/customer-service";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 50));
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const includeArchived = searchParams.get("archived") === "true";
    if (includeArchived && authorization.session.role === "CASHIER") {
      return Response.json({ error: "You do not have permission to view archived customers." }, { status: 403 });
    }
    const where: Prisma.CustomerWhereInput = {
      archived: includeArchived,
      ...(search ? {
        OR: [
          { name: { contains: search } },
          { phone: { contains: search } },
          { aliases: { some: { alias: { contains: search } } } },
        ],
      } : {}),
    };
    const [customers, totalCount] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { name: "asc" },
        include: { aliases: true },
      }),
      prisma.customer.count({ where }),
    ]);
    const totals = customers.length
      ? await prisma.ledgerEntry.groupBy({
        by: ["customerId"],
        where: { customerId: { in: customers.map((customer) => customer.id) } },
        _sum: { amount: true },
      })
      : [];
    const balances = new Map(totals.map((entry) => [entry.customerId, entry._sum.amount ?? new Prisma.Decimal(0)]));
    return Response.json({
      customers: customers.map((customer) => ({
        ...customer,
        balance: balances.get(customer.id) ?? new Prisma.Decimal(0),
      })),
      totalCount,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Customers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = customerCreateInput.parse(await request.json());
    const customer = await prisma.$transaction(async (transaction) => {
      const created = await createCustomer(transaction, input, authorization.session.userId);
      return {
        ...created,
        aliases: await transaction.customerAlias.findMany({ where: { customerId: created.id } }),
        balance: await getCustomerBalance(transaction, created.id),
      };
    }, { isolationLevel: "Serializable" });
    return Response.json({ customer }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
