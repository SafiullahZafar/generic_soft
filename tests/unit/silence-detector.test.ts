import { describe, expect, it } from "vitest";
import { createSilenceDetector } from "../../src/app/voice/silence-detector";

function run(level: (ms: number) => number, limit = 70_000) {
  const detect = createSilenceDetector();
  for (let ms = 0; ms <= limit; ms += 50) {
    const decision = detect(level(ms), ms);
    if (decision !== "listening") return { decision, ms };
  }
  return { decision: "listening", ms: limit };
}

const speech = (ms: number) => (ms % 400 < 300 ? 0.2 : 0.02);

describe("silence detector", () => {
  it("finishes shortly after four seconds of speech", () => {
    const result = run((ms) => (ms > 500 && ms < 4_500 ? speech(ms) : 0.003));
    expect(result.decision).toBe("finished");
    expect(result.ms).toBeGreaterThan(5_500);
    expect(result.ms).toBeLessThan(6_500);
  });

  it("keeps listening past 12 seconds and through short pauses", () => {
    const result = run((ms) => (ms < 25_000 && !(ms > 8_000 && ms < 9_000) ? speech(ms) : 0.003));
    expect(result.decision).toBe("finished");
    expect(result.ms).toBeGreaterThan(25_000);
  });

  it("works over steady shop noise", () => {
    const result = run((ms) => (ms > 1_000 && ms < 5_000 ? speech(ms) + 0.04 : 0.04));
    expect(result.decision).toBe("finished");
    expect(result.ms).toBeLessThan(7_500);
  });

  it("hears a quiet voice", () => {
    const result = run((ms) => (ms > 1_000 && ms < 4_000 ? speech(ms) * 0.05 : 0.002));
    expect(result.decision).toBe("finished");
  });

  it("gives up when nobody speaks and ignores a single click", () => {
    expect(run((ms) => (ms === 2_000 ? 0.5 : 0.003))).toEqual({ decision: "no-speech", ms: 8_000 });
  });
});
