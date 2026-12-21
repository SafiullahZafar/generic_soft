import { requireRole } from "@/lib/auth";
import { voiceFeaturesEnabled } from "@/server/voice/gateway";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  return Response.json({ enabled: voiceFeaturesEnabled() });
}
