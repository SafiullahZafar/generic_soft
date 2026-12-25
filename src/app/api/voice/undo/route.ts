import { requireRole } from "@/lib/auth";
import { voiceErrorResponse } from "@/server/voice/error-response";
import { errorResponse, voiceDraftIdSchema } from "@/lib/validation";
import { undoVoiceDraft, VoiceServiceError } from "@/server/voice/service";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Voice");
  if (authorization.error) return authorization.error;
  const startedAt = Date.now();
  let status = 500;
  try {
    const { draftId } = voiceDraftIdSchema.parse(await request.json());
    await undoVoiceDraft(authorization.session.userId, draftId);
    status = 200;
    return Response.json({ status: "undone" });
  } catch (error) {
    const response = error instanceof VoiceServiceError
      ? voiceErrorResponse(error)
      : errorResponse(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({ userId: authorization.session.userId, action: "undo", status, latencyMs: Date.now() - startedAt }));
  }
}
