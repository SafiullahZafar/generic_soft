import { requireRole } from "@/lib/auth";
import { errorResponse, voiceDraftIdSchema } from "@/lib/validation";
import { enforceVoiceRateLimit, undoVoiceDraft, VoiceServiceError } from "@/server/voice/service";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const startedAt = Date.now();
  let status = 500;
  try {
    await enforceVoiceRateLimit(authorization.session.userId);
    const { draftId } = voiceDraftIdSchema.parse(await request.json());
    await undoVoiceDraft(authorization.session.userId, draftId);
    status = 200;
    return Response.json({ status: "undone" });
  } catch (error) {
    const response = error instanceof VoiceServiceError
      ? Response.json({ error: error.message }, { status: error.status })
      : errorResponse(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({ userId: authorization.session.userId, action: "undo", status, latencyMs: Date.now() - startedAt }));
  }
}
