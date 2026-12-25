import "server-only";

import { UNLIMITED } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/system-settings";
import { voiceRateLimit, VoiceGatewayError } from "@/server/voice/gateway";
import { VoiceServiceError, VoiceUnclearError } from "@/server/voice/service";

export type CommandKind = "voice" | "text";

const HOUR = 3_600_000;
// One command counts once, but may hold up to this many steps, each with a draft.
const MAX_STEPS_PER_COMMAND = 10;

function configuredRateLimit(name: "VOICE_MAX_PER_MINUTE" | "VOICE_MAX_PER_HOUR", fallback: number) {
  try {
    return voiceRateLimit(name, fallback);
  } catch (error) {
    if (error instanceof VoiceGatewayError) throw new VoiceServiceError(error.message, error.status);
    throw error;
  }
}

/** This user's own hourly limit: a number, unlimited, or null for the normal server-wide limit. */
async function hourlyLimit(userId: string, kind: CommandKind) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { isDemo: true, voiceLimit: true, textLimit: true },
  });
  const own = kind === "voice" ? user.voiceLimit : user.textLimit;
  if (own !== null || !user.isDemo) return own;
  const settings = await getSystemSettings();
  return kind === "voice" ? settings.demoVoiceLimit : settings.demoTextLimit;
}

/** What the browser shows: how many commands are left this hour, and when the next one is free. */
export async function commandUsage(userId: string, kind: CommandKind) {
  const limit = await hourlyLimit(userId, kind);
  if (limit === null || limit === UNLIMITED) return { limit: null, left: null, nextAt: null };
  const recent = await prisma.voiceRequestLog.findMany({
    where: { userId, kind, createdAt: { gt: new Date(Date.now() - HOUR) } },
    orderBy: { createdAt: "desc" },
    take: Math.max(limit, 1),
    select: { createdAt: true },
  });
  const left = Math.max(0, limit - recent.length);
  const oldest = recent.at(-1);
  return { limit, left, nextAt: left || !limit || !oldest ? null : new Date(oldest.createdAt.getTime() + HOUR) };
}

/** Counts one command against the user's limits, or refuses it. Returns the entry so it can be given back. */
export async function countCommand(userId: string, kind: CommandKind) {
  const limit = await hourlyLimit(userId, kind);
  const now = Date.now();
  const minuteAgo = new Date(now - 60_000);
  const hourAgo = new Date(now - HOUR);
  return prisma.$transaction(async (transaction) => {
    // Lock the user row, so two commands sent together cannot both take the last place.
    await transaction.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const [lastMinute, lastHour, sameKind] = await Promise.all([
      transaction.voiceRequestLog.count({ where: { userId, createdAt: { gt: minuteAgo } } }),
      transaction.voiceRequestLog.count({ where: { userId, createdAt: { gt: hourAgo } } }),
      transaction.voiceRequestLog.findMany({
        where: { userId, kind, createdAt: { gt: hourAgo } },
        orderBy: { createdAt: "desc" },
        take: Math.max(limit ?? 0, 1),
        select: { createdAt: true },
      }),
    ]);
    if (limit !== null && limit !== UNLIMITED && (limit === 0 || sameKind.length >= limit)) {
      const minutes = Math.max(1, Math.ceil((sameKind.at(-1) ? sameKind.at(-1)!.createdAt.getTime() + HOUR - now : 0) / 60_000));
      const name = kind === "voice" ? { en: "voice", ur: "آواز" } : { en: "typed", ur: "لکھے ہوئے" };
      throw limit === 0
        ? new VoiceUnclearError(`${kind === "voice" ? "Voice" : "Typed"} commands are switched off for you.`, `آپ کے لیے ${name.ur} کے حکم بند ہیں۔`, undefined, 429)
        : new VoiceUnclearError(
          `You have used all ${limit} ${name.en} commands for this hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
          `اس گھنٹے کے ${limit} ${name.ur} کے حکم ختم ہو گئے۔ ${minutes} منٹ بعد دوبارہ کوشش کریں۔`,
          undefined,
          429,
        );
    }
    if (lastMinute >= configuredRateLimit("VOICE_MAX_PER_MINUTE", 15) ||
        (limit === null && lastHour >= configuredRateLimit("VOICE_MAX_PER_HOUR", 120))) {
      throw new VoiceServiceError("Too many voice requests. Please wait a moment and try again.", 429);
    }
    return transaction.voiceRequestLog.create({ data: { userId, kind }, select: { id: true } });
  });
}

/** A command that failed on our side should not cost the user one of theirs. */
export async function giveBackCommand(id: number) {
  await prisma.voiceRequestLog.deleteMany({ where: { id } });
}

/** Limits the follow-up steps of a command, which never reach the AI service. */
export async function enforceVoiceStepLimit(userId: string) {
  const drafts = await prisma.voiceDraft.count({ where: { userId, createdAt: { gte: new Date(Date.now() - 60_000) } } });
  if (drafts >= configuredRateLimit("VOICE_MAX_PER_MINUTE", 15) * MAX_STEPS_PER_COMMAND) {
    throw new VoiceServiceError("Too many voice requests. Please wait a moment and try again.", 429);
  }
}
