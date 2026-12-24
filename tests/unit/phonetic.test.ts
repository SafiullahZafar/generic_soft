import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/services/normalize-text", () => import("../../src/server/services/normalize-text"));
const { phoneticKey } = await import("../../src/server/voice/phonetic");

describe("phoneticKey", () => {
  it.each([["چپس", "chips"], ["اسلم", "Aslam"], ["طارق", "Tariq"], ["پیپسی", "Pepsi"], ["بسکٹ", "biscuit"], ["زنگر برگر", "Zinger Burger"]])(
    "gives %s and %s the same outline", (urdu, latin) => expect(phoneticKey(urdu)).toBe(phoneticKey(latin)),
  );

  it("keeps different products apart", () => expect(phoneticKey("چپس")).not.toBe(phoneticKey("soap")));
});
