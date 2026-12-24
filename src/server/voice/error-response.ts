import "server-only";

import { ZodError } from "zod";
import { VoiceGatewayError } from "@/server/voice/gateway";
import { VoiceServiceError, VoiceUnclearError } from "@/server/voice/service";

/** Turns a failed voice command into the answer the browser shows and speaks. */
export function voiceErrorResponse(error: unknown) {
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
