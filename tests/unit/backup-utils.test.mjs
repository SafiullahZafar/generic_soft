import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { decodeSnapshotValue, encodeSnapshotValue } from "../../scripts/backup-utils.mjs";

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
});
