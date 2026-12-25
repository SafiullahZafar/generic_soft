import { requireRole } from "@/lib/auth";
import { customerArchiveInput, customerUpdateInput, errorResponse } from "@/lib/validation";
import { getCustomerBalance, setCustomerArchived, updateCustomer } from "@/server/services/customer-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Customers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        aliases: true,
        ledger: {
          orderBy: { createdAt: "desc" },
          take: 100,
          include: {
            order: { select: { orderNumber: true } },
            payment: { select: { method: true } },
            createdBy: { select: { name: true } },
          },
        },
      },
    });
    if (!customer || (customer.archived && authorization.session.role === "CASHIER")) {
      return Response.json({ error: "Customer not found." }, { status: 404 });
    }
    return Response.json({ customer: { ...customer, balance: await getCustomerBalance(prisma, id) } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Customers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const body: unknown = await request.json();
    const archive = customerArchiveInput.safeParse(body);
    const customer = await prisma.$transaction(async (transaction) => {
      if (archive.success) return setCustomerArchived(transaction, id, archive.data.archived);
      const input = customerUpdateInput.parse(body);
      return updateCustomer(transaction, id, input);
    }, { isolationLevel: "Serializable" });
    return Response.json({ customer: { ...customer, balance: await getCustomerBalance(prisma, id) } });
  } catch (error) {
    if (error instanceof Error && error.message === "Customer not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message.includes("non-zero balance")) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Customers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const customer = await prisma.$transaction(
      (transaction) => setCustomerArchived(transaction, id, true),
      { isolationLevel: "Serializable" },
    );
    return Response.json({ customer });
  } catch (error) {
    if (error instanceof Error && error.message === "Customer not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message.includes("non-zero balance")) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
