import { describe, expect, it } from "vitest";
import { resolveAuthCookiePrefix } from "./cookie-prefix";

describe("resolveAuthCookiePrefix", () => {
  it("defaults to qnxus so production cookie names never change", () => {
    expect(resolveAuthCookiePrefix(undefined)).toBe("qnxus");
    expect(resolveAuthCookiePrefix("")).toBe("qnxus");
  });
  it("accepts a simple prefix", () => {
    expect(resolveAuthCookiePrefix("qnxus_staging")).toBe("qnxus_staging");
  });
  it("rejects anything that is not a plain cookie-name token", () => {
    for (const bad of ["__Host-x", "a b", "x;y", "Staging", "1abc", "a".repeat(41)]) {
      expect(resolveAuthCookiePrefix(bad)).toBe("qnxus");
    }
  });
});
