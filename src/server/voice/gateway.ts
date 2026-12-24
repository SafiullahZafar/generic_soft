import "server-only";

import { isIP } from "node:net";

export class VoiceGatewayError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "VoiceGatewayError";
  }
}

function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const octets = host.split(".").map(Number);
    const [first, second] = octets;
    return first === 10 ||
      first === 127 ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254) ||
      (first === 100 && second >= 64 && second <= 127);
  }
  if (ipVersion === 6) {
    return host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb");
  }
  return false;
}

function getVoiceConfig() {
  const urlValue = process.env.VOICE_BRAIN_URL;
  const key = process.env.VOICE_BRAIN_KEY;
  const clientId = process.env.VOICE_CLIENT_ID;
  if (process.env.VOICE_ENABLED !== "true") {
    throw new VoiceGatewayError("Voice is disabled or not configured. Ask an administrator to check the server settings.", 503);
  }
  if (!urlValue || !key || !clientId) {
    console.error("Voice service configuration rejected: VOICE_ENABLED is true but required server settings are missing.");
    throw new VoiceGatewayError("Voice is enabled but not fully configured. Ask an administrator to check the server settings.", 503);
  }

  let url: URL;
  try {
    url = new URL(urlValue);
  } catch {
    console.error("Voice service configuration rejected: VOICE_BRAIN_URL is not a valid URL.");
    throw new VoiceGatewayError("Voice service URL is invalid.", 503);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isPrivateHost(url.hostname))) {
    console.error("Voice service configuration rejected: production URL must use HTTPS or a private host.");
    throw new VoiceGatewayError("Voice service must use HTTPS unless it is on a private network.", 503);
  }
  if (url.username || url.password || url.search || url.hash) {
    console.error("Voice service configuration rejected: URL credentials, query parameters, and fragments are not allowed.");
    throw new VoiceGatewayError("Voice service URL must not contain credentials or query parameters.", 503);
  }
  return { url: url.toString().replace(/\/$/, ""), key, clientId };
}

export function voiceFeaturesEnabled() {
  try {
    getVoiceConfig();
    return true;
  } catch {
    return false;
  }
}

export function voiceAmountLimit() {
  const configured = process.env.VOICE_MAX_AMOUNT;
  if (!configured) return "200000";
  if (!/^\d+(?:\.\d{1,2})?$/.test(configured)) {
    throw new VoiceGatewayError("VOICE_MAX_AMOUNT must be a positive decimal amount.", 503);
  }
  return configured;
}

export function voiceAudioByteLimit() {
  const configured = process.env.VOICE_MAX_AUDIO_BYTES;
  if (!configured) return 1_000_000;
  const limit = Number(configured);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new VoiceGatewayError("VOICE_MAX_AUDIO_BYTES must be a positive integer.", 503);
  }
  return limit;
}

export function voiceRateLimit(name: "VOICE_MAX_PER_MINUTE" | "VOICE_MAX_PER_HOUR", fallback: number) {
  const configured = process.env[name];
  if (!configured) return fallback;
  const limit = Number(configured);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new VoiceGatewayError(`${name} must be a positive integer.`, 503);
  }
  return limit;
}

type ReplyLanguage = "en" | "ur";

async function postVoiceBrain(path: "understand" | "voice", body: BodyInit, replyLanguage: ReplyLanguage, contentType?: string) {
  const config = getVoiceConfig();
  const headers = new Headers({
    "X-Internal-Key": config.key,
    "X-Client-Id": config.clientId,
    "X-Reply-Language": replyLanguage,
  });
  if (contentType) headers.set("Content-Type", contentType);
  try {
    const response = await fetch(`${config.url}/${path}`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 422 && path === "understand") {
        // Typed text is validated by this app, so a rejection means the two services disagree.
        console.error("voice-brain rejected a typed request; it is probably running older code.");
        throw new VoiceGatewayError("The voice service is out of date. Restart it, then try again.", 503);
      }
      const status = [422, 413, 415, 429, 503].includes(response.status) ? response.status : 502;
      const message = status === 429
        ? "Voice service is busy. Please wait a moment and try again."
        : status === 422
          ? "No clear speech was understood. Try again or type your request."
          : status === 413 || status === 415
            ? "This recording is too large or uses an unsupported audio format."
            : "Voice service is temporarily unavailable. Please try again.";
      throw new VoiceGatewayError(message, status);
    }
    return await response.json() as unknown;
  } catch (error) {
    if (error instanceof VoiceGatewayError) throw error;
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new VoiceGatewayError("Voice service took too long to respond. Please try again.", 503);
    }
    throw new VoiceGatewayError("Voice service is temporarily unavailable. Please try again.", 503);
  }
}

export async function synthesizeSpeech(text: string) {
  const config = getVoiceConfig();
  let response: Response;
  try {
    response = await fetch(`${config.url}/speak`, {
      method: "POST",
      headers: {
        "X-Internal-Key": config.key,
        "X-Client-Id": config.clientId,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(12_000),
    });
    if (response.ok) return await response.arrayBuffer();
  } catch {
    throw new VoiceGatewayError("Spoken replies are temporarily unavailable.", 503);
  }
  throw new VoiceGatewayError("Spoken replies are temporarily unavailable.", 503);
}

export function understandText(text: string, products: string[] = [], replyLanguage: ReplyLanguage = "en") {
  return postVoiceBrain("understand", JSON.stringify({ text, products }), replyLanguage, "application/json");
}

export function understandAudio(audio: File, products: string[] = [], replyLanguage: ReplyLanguage = "en") {
  const form = new FormData();
  const extension = audio.type.toLowerCase().includes("webm") ? "webm"
    : audio.type.toLowerCase().includes("ogg") ? "ogg"
      : audio.type.toLowerCase().includes("mp4") ? "mp4"
        : audio.type.toLowerCase().includes("m4a") ? "m4a"
          : audio.type.toLowerCase().includes("mpeg") || audio.type.toLowerCase().includes("mp3") ? "mp3"
            : "wav";
  form.append("audio", audio, `recording.${extension}`);
  form.append("language", "auto");
  form.append("products", JSON.stringify(products));
  return postVoiceBrain("voice", form, replyLanguage);
}
