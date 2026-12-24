import { requireRole } from "@/lib/auth";
import { voiceCommandTextSchema, voiceBrainResponseSchema, voiceLanguageSchema } from "@/lib/validation";
import { understandAudio, understandText, voiceAudioByteLimit, VoiceGatewayError } from "@/server/voice/gateway";
import { createVoiceCommand, enforceVoiceRateLimit, getVoiceProductNames, VoiceServiceError, VoiceUnclearError } from "@/server/voice/service";
import { ZodError } from "zod";

const allowedAudioTypes = new Map([
  ["audio/webm", "webm"],
  ["audio/ogg", "ogg"],
  ["application/ogg", "ogg"],
  ["audio/mp4", "mp4"],
  ["audio/x-m4a", "m4a"],
  ["audio/mpeg", "mp3"],
  ["audio/mp3", "mp3"],
  ["audio/wav", "wav"],
  ["audio/x-wav", "wav"],
  ["audio/wave", "wav"],
]);

function responseError(error: unknown) {
  if (error instanceof VoiceUnclearError) {
    return Response.json({ error: error.message, spoken: error.spoken, transcript: error.transcript }, { status: error.status });
  }
  if (error instanceof VoiceGatewayError || error instanceof VoiceServiceError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return Response.json({ error: "Voice service returned an invalid response. Please try again." }, { status: 502 });
  }
  console.error("Voice command failed.");
  return Response.json({ error: "Voice request failed. Please try again." }, { status: 500 });
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;

  const startedAt = Date.now();
  let action = "unknown";
  let status = 500;
  try {
    await enforceVoiceRateLimit(authorization.session.userId);
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    let response: unknown;

    if (contentType.includes("application/json")) {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        throw new VoiceServiceError("Enter a request before sending it.", 400);
      }
      const { text, replyLanguage } = voiceCommandTextSchema.parse(body);
      response = await understandText(text, await getVoiceProductNames(), replyLanguage);
    } else if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(request.headers.get("content-length"));
      const maximumBytes = voiceAudioByteLimit();
      if (Number.isFinite(contentLength) && contentLength > maximumBytes + 65_536) {
        throw new VoiceServiceError("Recording exceeds the maximum allowed size.", 413);
      }
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        throw new VoiceServiceError("Could not read the recording. Please record it again.", 400);
      }
      const audio = form.get("audio");
      if (!(audio instanceof File)) throw new VoiceServiceError("Choose a recording first.", 422);
      if (audio.size < 1 || audio.size > maximumBytes) {
        throw new VoiceServiceError("Recording exceeds the maximum allowed size.", 413);
      }
      const audioType = audio.type.toLowerCase().split(";")[0].trim();
      if (!allowedAudioTypes.has(audioType)) {
        throw new VoiceServiceError("Use a WebM, Ogg, MP4/M4A, MP3, or WAV recording.", 415);
      }
      const safeFile = new File([audio], `recording.${allowedAudioTypes.get(audioType)}`, {
        type: audioType,
      });
      response = await understandAudio(
        safeFile,
        await getVoiceProductNames(),
        voiceLanguageSchema.parse(form.get("replyLanguage")),
      );
    } else {
      throw new VoiceServiceError("Send text as JSON or audio as multipart form data.", 415);
    }

    const parsed = voiceBrainResponseSchema.parse(response);
    action = parsed.result.action;
    const result = await createVoiceCommand(
      authorization.session.userId,
      authorization.session.role,
      parsed,
    );
    status = 200;
    return Response.json(result);
  } catch (error) {
    const response = responseError(error);
    status = response.status;
    return response;
  } finally {
    console.info(JSON.stringify({
      userId: authorization.session.userId,
      action,
      status,
      latencyMs: Date.now() - startedAt,
    }));
  }
}
