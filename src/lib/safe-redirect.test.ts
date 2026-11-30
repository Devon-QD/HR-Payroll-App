import { describe, expect, it } from "vitest";

import { safeRedirectPath } from "@/src/lib/safe-redirect";

describe("safeRedirectPath", () => {
  it("keeps same-origin paths with query and hash", () => {
    expect(safeRedirectPath("/people/leave?tab=mine#top")).toBe(
      "/people/leave?tab=mine#top",
    );
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "people",
    "/\tevil",
    "",
    null,
    undefined,
  ])("falls back for %j", (value) => {
    expect(safeRedirectPath(value)).toBe("/");
  });

  it("uses the provided fallback", () => {
    expect(safeRedirectPath("//x", "/me")).toBe("/me");
  });
});
