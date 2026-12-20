import { describe, expect, it } from "vitest";
import { normalizeText } from "../../src/server/services/normalize-text";

describe("Urdu voice text normalization", () => {
  it("normalizes Arabic and Persian digits, diacritics, and Urdu letter variants", () => {
    expect(normalizeText("عَلِي كِتَاب ۱۲۳ ٤٥٦")).toBe("علی کتاب 123 456");
  });

  it("trims and collapses whitespace without changing Roman Urdu matching", () => {
    expect(normalizeText("  MURGHİ   GOSHT  ")).toBe("murghi gosht");
  });
});
