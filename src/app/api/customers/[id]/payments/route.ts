import { requireRole } from "@/lib/auth";
import { customerPaymentInput, errorResponse } from "@/lib/validation";
import { createCustomerPayment, getCustomerBalance } from "@/server/services/customer-service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Customers");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { id } = await context.params;
    const input = customerPaymentInput.parse(await request.json());
    const result = await prisma.$transaction(async (transaction) => {
      const payment = await createCustomerPayment(transaction, id, input, authorization.session.userId);
      return {
        payment,
        balance: await getCustomerBalance(transaction, id),
      };
    }, { isolationLevel: "Serializable" });
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "Customer not found.") {
      return Response.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message.startsWith("Archived customers")) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error);
  }
}
