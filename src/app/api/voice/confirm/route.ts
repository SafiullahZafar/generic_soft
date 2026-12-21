import { requireRole } from "@/lib/auth";
import { errorResponse, voiceConfirmInputSchema } from "@/lib/validation";
import { confirmVoiceDraft, enforceVoiceRateLimit, VoiceServiceError } from "@/server/voice/service";

function failure(error: unknown) {
  if (error instanceof VoiceServiceError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return errorResponse(error);
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const startedAt = Date.now();
  const action = "confirm";
  let status = 500;
  try {
    await enforceVoiceRateLimit(authorization.session.userId);
    const input = voiceConfirmInputSchema.parse(await request.json());
    const result = await confirmVoiceDraft(authorization.session.userId, authorization.session.role, input);
    status = 200;
    return Response.json(result);
  } catch (error) {
    const response = failure(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({ userId: authorization.session.userId, action, status, latencyMs: Date.now() - startedAt }));
  }
}
