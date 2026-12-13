import { describe, expect, it } from "vitest";

import { DEFAULT_ADMIN_LOGIN, DEFAULT_ADMIN_PASSWORD, isUnusedDefaultAdministrator } from "./initial-admin";

const unused = { email: "administrator", mustChangePassword: true, lastLoginAt: null };

describe("first sign-in of a new install", () => {
  it("is always the same user name and password", () => {
    expect(DEFAULT_ADMIN_LOGIN).toBe("administrator");
    expect(DEFAULT_ADMIN_PASSWORD).toBe("Password123456");
  });

  it("corrects an install from an older version that nobody has signed in to", () => {
    expect(isUnusedDefaultAdministrator([unused], true)).toBe(true);
  });

  it("never touches an install in use", () => {
    expect(isUnusedDefaultAdministrator([unused], false)).toBe(false);
    expect(isUnusedDefaultAdministrator([{ ...unused, lastLoginAt: new Date() }], true)).toBe(false);
    expect(isUnusedDefaultAdministrator([{ ...unused, mustChangePassword: false }], true)).toBe(false);
    expect(isUnusedDefaultAdministrator([{ ...unused, email: "admin@example.com" }], true)).toBe(false);
    expect(isUnusedDefaultAdministrator([unused, { ...unused, email: "second@example.com" }], true)).toBe(false);
    expect(isUnusedDefaultAdministrator([], true)).toBe(false);
  });
});
