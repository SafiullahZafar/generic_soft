import { describe, expect, it } from "vitest";
import { allowedFeatures, FEATURES } from "../../src/lib/access";
import { deviceName } from "../../src/lib/device";

const user = { role: "ADMIN" as const, isSuperAdmin: false, features: null as string | null };

describe("allowed features", () => {
  it("gives everything the role has when nothing was chosen", () => {
    expect(allowedFeatures(user)).toEqual([...FEATURES]);
    expect(allowedFeatures({ ...user, role: "CASHIER" })).toEqual(["Sales", "Orders", "Products", "Customers", "Voice"]);
  });
  it("only takes parts away, never adds to the role", () => {
    expect(allowedFeatures({ ...user, features: "Sales,Voice" })).toEqual(["Sales", "Voice"]);
    expect(allowedFeatures({ ...user, role: "CASHIER", features: "Sales,Expenses,Reports" })).toEqual(["Sales"]);
    expect(allowedFeatures({ ...user, features: "" })).toEqual([]);
  });
  it("never limits the super admin", () => {
    expect(allowedFeatures({ ...user, isSuperAdmin: true, features: "Sales" })).toEqual([...FEATURES]);
  });
});

describe("device name", () => {
  it.each([
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", "Chrome on Windows"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0", "Edge on Windows"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", "Chrome on Android phone"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", "Safari on iPhone"],
    [null, "Browser on unknown device"],
  ])("reads %s", (agent, expected) => expect(deviceName(agent)).toBe(expected));
});
