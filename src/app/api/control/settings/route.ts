import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/system-settings";
import { systemSettingsInput } from "@/server/control-service";
import { controlErrorResponse } from "../error-response";

export async function PUT(request: Request) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    const data = systemSettingsInput.parse(await request.json());
    await getSystemSettings();
    await prisma.systemSettings.update({ where: { id: 1 }, data });
    return Response.json({ ok: true });
  } catch (error) {
    return controlErrorResponse(error);
  }
}
