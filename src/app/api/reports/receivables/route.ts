import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { Prisma } from "@prisma/client";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Reports");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const balances = await prisma.ledgerEntry.groupBy({
      by: ["customerId"],
      _sum: { amount: true },
    });
    const nonZeroBalances = balances
      .map((entry) => ({ customerId: entry.customerId, balance: new Prisma.Decimal(entry._sum.amount ?? 0) }))
      .filter((entry) => !entry.balance.isZero());
    const customers = await prisma.customer.findMany({
      where: { archived: false, id: { in: nonZeroBalances.map((entry) => entry.customerId) } },
      select: { id: true, name: true, phone: true },
      orderBy: { name: "asc" },
    });
    const balanceById = new Map(nonZeroBalances.map((entry) => [entry.customerId, entry.balance]));
    const rows = customers.map((customer) => ({
      ...customer,
      balance: balanceById.get(customer.id) ?? new Prisma.Decimal(0),
    }));
    const due = rows.reduce(
      (sum, customer) => sum.plus(customer.balance.isPositive() ? customer.balance : 0),
      new Prisma.Decimal(0),
    );
    const advances = rows.reduce(
      (sum, customer) => sum.plus(customer.balance.isNegative() ? customer.balance.negated() : 0),
      new Prisma.Decimal(0),
    );
    return Response.json({ customers: rows, totalReceivable: due, totalAdvance: advances });
  } catch (error) {
    return errorResponse(error);
  }
}
