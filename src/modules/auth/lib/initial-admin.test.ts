import { describe, expect, it } from "vitest";

import { DEFAULT_ADMIN_LOGIN, resolveInitialAdminPassword } from "./initial-admin";

describe("first sign-in of a new install", () => {
  it("uses the default user name and password when nothing is set", () => {
    expect(DEFAULT_ADMIN_LOGIN).toBe("administrator");
    for (const unset of [undefined, "", "   "]) {
      expect(resolveInitialAdminPassword(unset)).toEqual({ password: "Password123456", source: "default", warning: null });
    }
  });

  it("uses the install's own password when one is set", () => {
    expect(resolveInitialAdminPassword(" a-long-own-password ")).toEqual({
      password: "a-long-own-password",
      source: "environment",
      warning: null,
    });
  });

  it("falls back to the default, with a warning that does not repeat it, when the set one is too short", () => {
    const result = resolveInitialAdminPassword("short-one");
    expect(result.password).toBe("Password123456");
    expect(result.source).toBe("default");
    expect(result.warning).toContain("shorter than 12 characters");
    expect(result.warning).not.toContain("short-one");
  });
});
