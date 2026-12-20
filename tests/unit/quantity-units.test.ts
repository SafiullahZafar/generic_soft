import { describe, expect, it } from "vitest";
import { normalizeQuantity } from "../../src/server/services/quantity-units";

describe("canonical quantity conversion", () => {
  it("converts grams to kilograms without losing supported precision", () => {
    expect(normalizeQuantity("500", "GRAM", "KG").toFixed(3)).toBe("0.500");
  });

  it("converts half a dozen to six pieces", () => {
    expect(normalizeQuantity("0.5", "DOZEN", "PIECE").toFixed(3)).toBe("6.000");
  });

  it("rejects conversions between different unit families", () => {
    expect(() => normalizeQuantity("1", "LITER", "KG"))
      .toThrow("Cannot convert liter to kg.");
  });

  it("rejects fractional pieces and non-half-dozen quantities", () => {
    expect(() => normalizeQuantity("1.5", "PIECE", "PIECE")).toThrow("Piece quantities must be whole numbers.");
    expect(() => normalizeQuantity("0.3", "DOZEN", "PIECE")).toThrow("Dozen quantities must use half-dozen increments.");
  });
});
