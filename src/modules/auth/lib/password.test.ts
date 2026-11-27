import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword, verifyPasswordAsync } from "./password";

describe("verifyPasswordAsync", () => {
  const hash = hashPassword("Correct-Horse-1");

  it("accepts the right password like verifyPassword", async () => {
    expect(verifyPassword("Correct-Horse-1", hash)).toBe(true);
    await expect(verifyPasswordAsync("Correct-Horse-1", hash)).resolves.toBe(true);
  });

  it("rejects a wrong password", async () => {
    await expect(verifyPasswordAsync("wrong", hash)).resolves.toBe(false);
  });

  it("rejects missing or malformed hashes", async () => {
    await expect(verifyPasswordAsync("x", null)).resolves.toBe(false);
    await expect(verifyPasswordAsync("x", "bcrypt$abc$def")).resolves.toBe(false);
    await expect(verifyPasswordAsync("x", "scrypt$$")).resolves.toBe(false);
  });
});
