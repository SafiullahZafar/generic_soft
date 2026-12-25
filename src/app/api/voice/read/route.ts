import { requireRole } from "@/lib/auth";
import { errorResponse, voiceReadChoiceSchema } from "@/lib/validation";
import { getBalanceForVoiceChoice, VoiceServiceError } from "@/server/voice/service";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Voice");
  if (authorization.error) return authorization.error;
  const startedAt = Date.now();
  let status = 500;
  try {
    const input = voiceReadChoiceSchema.parse(await request.json());
    const result = await getBalanceForVoiceChoice(authorization.session.userId, input.customerId);
    status = 200;
    return Response.json({ action: input.action, fields: result, readOnly: true });
  } catch (error) {
    const response = error instanceof VoiceServiceError
      ? Response.json({ error: error.message }, { status: error.status })
      : errorResponse(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({ userId: authorization.session.userId, action: "check_balance", status, latencyMs: Date.now() - startedAt }));
  }
}
