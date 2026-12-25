import { requireRole } from "@/lib/auth";
import { errorResponse, expenseCategoryInput } from "@/lib/validation";
import { aliasRows } from "@/server/services/aliases";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses", "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const categories = await prisma.expenseCategory.findMany({ include: { aliases: true }, orderBy: { name: "asc" } });
    return Response.json({ categories });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Expenses", "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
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
