export type SilenceDecision = "listening" | "finished" | "no-speech";

export const MAX_RECORDING_MS = 60_000;
const SILENCE_AFTER_SPEECH_MS = 1_600;
const NO_SPEECH_MS = 8_000;
const MIN_SPEECH_MS = 150;
const NOISE_WINDOW_MS = 3_000;
const MIN_THRESHOLD = 0.012;
const MAX_THRESHOLD = 0.15;

/** Decides when a speaker has finished, using loudness relative to recent background noise. */
export function createSilenceDetector() {
  let startedAt: number | null = null;
  let previousAt = 0;
  let loudMs = 0;
  let lastSpeechAt: number | null = null;
  let recent: { at: number; level: number }[] = [];

  return function update(level: number, at: number): SilenceDecision {
    if (startedAt === null) {
      startedAt = at;
      previousAt = at;
    }
    const elapsed = at - previousAt;
    previousAt = at;
    recent = recent.filter((sample) => at - sample.at <= NOISE_WINDOW_MS);
    recent.push({ at, level });
    const noise = Math.min(...recent.map((sample) => sample.level));
    const threshold = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, noise * 2.5));

    if (level > threshold) {
      loudMs += elapsed;
      if (lastSpeechAt !== null || loudMs >= MIN_SPEECH_MS) lastSpeechAt = at;
    } else if (lastSpeechAt === null) {
      loudMs = 0;
    }

    if (at - startedAt >= MAX_RECORDING_MS) return lastSpeechAt === null ? "no-speech" : "finished";
    if (lastSpeechAt === null) return at - startedAt >= NO_SPEECH_MS ? "no-speech" : "listening";
    return at - lastSpeechAt >= SILENCE_AFTER_SPEECH_MS ? "finished" : "listening";
  };
}
