import { hash } from "bcryptjs";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, userInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const userUpdateInput = userInput.partial().extend({ password: userInput.shape.password.optional() });

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const input = userUpdateInput.parse(await request.json());
    if (!Object.keys(input).length) return Response.json({ error: "Provide at least one field to update." }, { status: 400 });
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.password ? { passwordHash: await hash(input.password, 12) } : {}),
      },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
    return Response.json({ user });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    if (id === authorization.session.userId) return Response.json({ error: "You cannot delete your own account." }, { status: 409 });
    const user = await prisma.user.findUnique({
      where: { id },
      include: { _count: { select: { orders: true, stockMovements: true, createdExpenses: true } } },
    });
    if (!user) return Response.json({ error: "User not found." }, { status: 404 });
    if (user._count.orders || user._count.stockMovements || user._count.createdExpenses) {
      return Response.json({ error: "This user has activity records and cannot be deleted." }, { status: 409 });
    }
    await prisma.user.delete({ where: { id } });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
