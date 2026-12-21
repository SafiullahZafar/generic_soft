import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, expenseCategoryInput } from "@/lib/validation";
import { aliasRows } from "@/server/services/aliases";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const categories = await prisma.expenseCategory.findMany({ include: { aliases: true }, orderBy: { name: "asc" } });
    return Response.json({ categories });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"]);
  if (authorization.error) return authorization.error;
  try {
    const input = expenseCategoryInput.parse(await request.json());
    const category = await prisma.expenseCategory.create({
      data: { name: input.name, aliases: { create: aliasRows(input.aliases) } },
      include: { aliases: true },
    });
    return Response.json({ category }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
