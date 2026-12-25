import { compare } from "bcryptjs";
import { z } from "zod";
import { allowedFeatures } from "@/lib/access";
import { createSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";

const loginInput = z.object({
  email: z.string().email().transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  try {
    const input = loginInput.parse(await request.json());
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user || user.isDemo || !(await compare(input.password, user.passwordHash))) {
      return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
    }
    if (!user.isActive) {
      return Response.json({ error: "This account is switched off. Ask your administrator." }, { status: 403 });
    }
    await createSession(user);
    return Response.json({
      user: { id: user.id, name: user.name, role: user.role, isDemo: false, isSuperAdmin: user.isSuperAdmin, features: allowedFeatures(user) },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
