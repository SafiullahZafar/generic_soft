import { hash } from "bcryptjs";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, userInput } from "@/lib/validation";

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const role = searchParams.get("role");
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || 25));
    const where = {
      ...(search ? { OR: [{ name: { contains: search } }, { email: { contains: search } }] } : {}),
      ...(role && ["ADMIN", "MANAGER", "CASHIER"].includes(role) ? { role: role as "ADMIN" | "MANAGER" | "CASHIER" } : {}),
    };
    const [users, totalCount] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, name: true, email: true, role: true, createdAt: true },
        orderBy: { name: "asc" },
      }),
      prisma.user.count({ where }),
    ]);
    return Response.json({ users, totalCount, page, limit });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const input = userInput.parse(await request.json());
    const user = await prisma.user.create({
      data: { name: input.name, email: input.email, role: input.role, passwordHash: await hash(input.password, 12) },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
    return Response.json({ user }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
