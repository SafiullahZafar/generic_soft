import { describe, expect, it } from "vitest";
import { moneyInput, productInput, quantityInput, saleInput } from "../../src/lib/validation";

describe("decimal input validation", () => {
  it("accepts three-place quantities and rejects finer precision", () => {
    expect(quantityInput.parse("0.125").toFixed(3)).toBe("0.125");
    expect(() => quantityInput.parse("0.0001")).toThrow();
  });

  it("rejects money with more than two decimal places", () => {
    expect(moneyInput.parse("10.25").toFixed(2)).toBe("10.25");
    expect(() => moneyInput.parse("10.255")).toThrow();
  });

  it("accepts fractional kilograms but requires whole piece stock", () => {
    const baseProduct = { sku: "TEST-1", name: "Test", price: "1.00", category: "Test" };
    expect(productInput.parse({ ...baseProduct, stock: "0.125", reorderLevel: "0.5", unit: "KG" }).stock.toFixed(3)).toBe("0.125");
    expect(() => productInput.parse({ ...baseProduct, stock: "1.5", unit: "PIECE" })).toThrow();
  });

  it("accepts fractional sale quantities for server unit checks", () => {
    const sale = saleInput.parse({ paymentMethod: "CASH", items: [{ productId: 1, quantity: "0.5" }] });
    expect(sale.items[0].quantity.toFixed(3)).toBe("0.500");
  });

  it("requires a customer for credit sales and preserves decimal payment amounts", () => {
    expect(() => saleInput.parse({
      paymentMethod: "CREDIT",
      items: [{ productId: 1, quantity: "1" }],
    })).toThrow("Choose a customer for a credit sale.");
    const sale = saleInput.parse({
      paymentMethod: "CREDIT",
      customerId: "customer-1",
      paidAmount: "2.50",
      items: [{ productId: 1, quantity: "1" }],
    });
    expect(sale.paidAmount.toFixed(2)).toBe("2.50");
  });
});
