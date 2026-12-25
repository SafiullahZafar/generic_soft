import { requireRole } from "@/lib/auth";
import { voiceFeaturesEnabled } from "@/server/voice/gateway";
import { commandUsage } from "@/server/voice/limits";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Voice");
  if (authorization.error) return authorization.error;
  const { userId } = authorization.session;
  const [voice, text] = await Promise.all([commandUsage(userId, "voice"), commandUsage(userId, "text")]);
  return Response.json({ enabled: voiceFeaturesEnabled(), usage: { voice, text } });
}
