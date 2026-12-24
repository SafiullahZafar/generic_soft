import { requireRole } from "@/lib/auth";
import { voiceNextStepSchema } from "@/lib/validation";
import { voiceErrorResponse } from "@/server/voice/error-response";
import { createVoiceCommand, enforceVoiceStepLimit } from "@/server/voice/service";

/** Prepares the next step of a command that was already understood. Uses no AI call. */
export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const { userId, role } = authorization.session;
  const startedAt = Date.now();
  let action = "unknown";
  let status = 500;
  try {
    const { step } = voiceNextStepSchema.parse(await request.json());
    action = step.action;
    await enforceVoiceStepLimit(userId);
    const result = await createVoiceCommand(userId, role, { result: step });
    status = 200;
    return Response.json(result);
  } catch (error) {
    const response = voiceErrorResponse(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({ userId, action, status, latencyMs: Date.now() - startedAt }));
  }
}
