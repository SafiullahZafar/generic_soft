import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  decodeSnapshotValue,
  encodeSnapshotValue,
  normalizeDatabaseRows,
} from "../../scripts/backup-utils.mjs";

describe("database backup value encoding", () => {
  it("round-trips exact Decimal, millisecond DateTime, null, long text, bytes, and Urdu", () => {
    const original = {
      amount: new Prisma.Decimal("123456789.12"),
      occurredAt: new Date("2024-02-03T04:05:06.789Z"),
      absent: null,
      longText: `${"دکان کی رسید ".repeat(12000)} end`,
      logoBytes: Buffer.from([0, 1, 2, 127, 128, 255]),
      urdu: "گاہک کا نام",
    };

    const encoded = encodeSnapshotValue(original);
    const decoded = decodeSnapshotValue(JSON.parse(JSON.stringify(encoded)));

    expect(encoded.amount).toBe("123456789.12");
    expect(encoded.occurredAt.value).toBe("2024-02-03T04:05:06.789Z");
    expect(decoded).toEqual({ ...original, amount: "123456789.12" });
    expect(Buffer.isBuffer(decoded.logoBytes)).toBe(true);
  });

  it("normalizes the pre-Phase 1 schema with the same defaults as its migration", () => {
    const orders = normalizeDatabaseRows("orders", [{
      id: "cash-order",
      paymentMethod: "CASH",
      total: new Prisma.Decimal("12.34"),
    }], ["id", "paymentMethod", "total"]);
    const otherLegacyOrder = normalizeDatabaseRows("orders", [{
      id: "other-order",
      paymentMethod: "OTHER",
      total: new Prisma.Decimal("3.45"),
    }], ["id", "paymentMethod", "total"]);
    const products = normalizeDatabaseRows("products", [{
      id: 1,
      stock: new Prisma.Decimal("2.500"),
    }], ["id", "stock"]);
    const expenses = normalizeDatabaseRows("expenses", [{
      id: "expense",
      amount: new Prisma.Decimal("1.00"),
    }], ["id", "amount"]);

    expect(orders[0]).toMatchObject({
      customerId: null,
      paidAmount: "12.34",
      source: "pos",
    });
    expect(otherLegacyOrder[0].paidAmount).toBe("0");
    expect(products[0]).toMatchObject({ unit: "PIECE", trackStock: true });
    expect(expenses[0].source).toBe("pos");
  });

  it("adds voice-schema defaults when backing up the still-unmigrated development schema", () => {
    const customers = normalizeDatabaseRows("customers", [{ id: "customer", name: "علی" }], ["id", "name"]);
    const products = normalizeDatabaseRows("products", [{ id: 1, stock: new Prisma.Decimal("2.000") }], ["id", "stock"]);
    const movements = normalizeDatabaseRows("stockMovements", [{ id: 1, quantity: new Prisma.Decimal("-1.000") }], ["id", "quantity"]);
    const expenses = normalizeDatabaseRows("expenses", [{ id: "expense", amount: new Prisma.Decimal("2.00") }], ["id", "amount"]);

    expect(customers[0]).toMatchObject({ openingBalance: "0", voiceDraftId: null });
    expect(products[0]).toMatchObject({ isSystem: false });
    expect(movements[0]).toMatchObject({ source: "pos", voiceDraftId: null });
    expect(expenses[0]).toMatchObject({ source: "pos", voiceDraftId: null, voidedAt: null, voidedById: null });
  });
});
