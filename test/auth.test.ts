import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../worker/lib/crypto";
import { slugFromPath, tenantApiPath, tenantAppPath } from "../worker/lib/tenant";
import { can } from "../shared/permissions";

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const h = await hashPassword("s3cret-pass");
    expect(h.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("s3cret-pass", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("slugFromPath", () => {
  it("extracts the shop slug from the tenant API prefix", () => {
    expect(slugFromPath("/api/t/cafe-a/menu")).toBe("cafe-a");
    expect(slugFromPath("/api/t/cafe-a")).toBe("cafe-a");
  });

  it("treats platform and non-API paths as having no shop", () => {
    expect(slugFromPath("/api/platform/signup")).toBeNull();
    expect(slugFromPath("/s/cafe-a/pos")).toBeNull();
    expect(slugFromPath("/api/t/")).toBeNull();
    expect(slugFromPath("/api/t/Cafe/menu")).toBeNull();
    expect(slugFromPath("/api/tx/cafe/menu")).toBeNull();
  });

  it("builds shop paths", () => {
    expect(tenantApiPath("cafe")).toBe("/api/t/cafe");
    expect(tenantAppPath("cafe")).toBe("/s/cafe");
  });
});

describe("permissions", () => {
  it("restricts roles", () => {
    expect(can("owner", "users.manage")).toBe(true);
    expect(can("manager", "users.manage")).toBe(false);
    expect(can("manager", "order.void")).toBe(true);
    expect(can("cashier", "order.void")).toBe(false);
    expect(can("cashier", "pos")).toBe(true);
    expect(can("kitchen", "pos")).toBe(false);
  });
});
