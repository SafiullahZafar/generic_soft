import { requireRole } from "@/lib/auth";
import { errorResponse, voiceSpeakInputSchema } from "@/lib/validation";
import { synthesizeSpeech, VoiceGatewayError } from "@/server/voice/gateway";

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"], "Voice");
  if (authorization.error) return authorization.error;
  try {
    const { text } = voiceSpeakInputSchema.parse(await request.json());
    return new Response(await synthesizeSpeech(text), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof VoiceGatewayError) return Response.json({ error: error.message }, { status: error.status });
    return errorResponse(error);
  }
}
