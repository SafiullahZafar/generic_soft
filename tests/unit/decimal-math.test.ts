import { describe, expect, it } from "vitest";
import { allocateMoney, calculateLineTotals, calculateOrderTotals, money, sumDecimals } from "../../src/lib/decimal-math";

describe("decimal money calculations", () => {
  it("rounds each line half-up before summing", () => {
    const result = calculateLineTotals([
      { unitCost: "0.05", quantity: "0.1" },
      { unitCost: "0.05", quantity: "0.1" },
    ]);

    expect(result.lineTotals.map((value) => value.toFixed(2))).toEqual(["0.01", "0.01"]);
    expect(result.total.toFixed(2)).toBe("0.02");
  });

  it("calculates discount, order-level tax, and total using rounded amounts", () => {
    const result = calculateOrderTotals(
      [{ unitPrice: "0.03", quantity: "1" }, { unitPrice: "0.02", quantity: "1" }],
      "0.01",
      "10",
    );

    expect(result.subtotal.toFixed(2)).toBe("0.05");
    expect(result.discount.toFixed(2)).toBe("0.01");
    expect(result.tax.toFixed(2)).toBe("0.00");
    expect(result.total.toFixed(2)).toBe("0.04");
  });

  it("calculates cart totals with fractional quantities without floating-point drift", () => {
    const result = calculateOrderTotals([
      { unitPrice: "0.10", quantity: "3.000" },
      { unitPrice: "0.20", quantity: "1.000" },
    ], "0", "10");

    expect(result.lineTotals.map((value) => value.toFixed(2))).toEqual(["0.30", "0.20"]);
    expect(result.subtotal.toFixed(2)).toBe("0.50");
    expect(result.tax.toFixed(2)).toBe("0.05");
    expect(result.total.toFixed(2)).toBe("0.55");
  });

  it("rounds half-cent tax up to the next cent", () => {
    const result = calculateOrderTotals([{ unitPrice: "0.05", quantity: "1" }], "0", "10");
    expect(result.tax.toFixed(2)).toBe("0.01");
    expect(money("0.005").toFixed(2)).toBe("0.01");
  });

  it("rejects discounts larger than the subtotal", () => {
    expect(() => calculateOrderTotals([{ unitPrice: "1.00", quantity: "1" }], "1.01", "8"))
      .toThrow("Discount must be between zero and the sale subtotal.");
  });

  it("allocates rounded order totals without losing cents", () => {
    const shares = allocateMoney("10.00", ["1", "1", "1"]);
    expect(shares.reduce((sum, share) => sum.plus(share), sumDecimals([])).toFixed(2)).toBe("10.00");
  });
});
