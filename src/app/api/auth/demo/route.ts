import { allowedFeatures } from "@/lib/access";
import { createSession, rememberDemoUser, rememberedDemoUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/system-settings";
import { errorResponse } from "@/lib/validation";
import { DemoError, startDemo, switchDemo } from "@/server/demo-service";
import { z } from "zod";

const demoInput = z.object({ type: z.enum(["MART", "KITCHEN"]).default("MART") });

/** Whether the sign-in page should offer the demo. */
export async function GET() {
  const { demoEnabled } = await getSystemSettings();
  return Response.json({ enabled: demoEnabled });
}

/** Opens the demo without an account. The same browser always comes back to the same demo user. */
export async function POST(request: Request) {
  try {
    const { type } = demoInput.parse(await request.json().catch(() => ({})));
    const { demoEnabled } = await getSystemSettings();
    if (!demoEnabled) throw new DemoError("The demo is closed at the moment.", 403);
    const knownId = await rememberedDemoUserId();
    const known = knownId ? await prisma.user.findFirst({ where: { id: knownId, isDemo: true } }) : null;
    if (known && !known.isActive) throw new DemoError("This demo was closed by the administrator.", 403);
    if (known) await switchDemo(known, type);
    const user = known ?? await startDemo(request, type);
    await rememberDemoUser(user.id);
    await createSession(user);
    return Response.json({
      user: { id: user.id, name: user.name, role: user.role, isDemo: true, isSuperAdmin: false, features: allowedFeatures(user) },
    });
  } catch (error) {
    if (error instanceof DemoError) return Response.json({ error: error.message }, { status: error.status });
    return errorResponse(error);
  }
}
