import { describe, expect, it } from "vitest";

import { relativeRedirect } from "@/src/lib/relative-redirect";

describe("relativeRedirect", () => {
  it("keeps the Location relative so the browser stays on its own host", () => {
    const response = relativeRedirect("/account/security/verify?next=%2Fpayroll");
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/account/security/verify?next=%2Fpayroll");
  });

  it("refuses absolute and protocol-relative targets", () => {
    expect(() => relativeRedirect("https://0.0.0.0:3000/x")).toThrow();
    expect(() => relativeRedirect("//evil.example/x")).toThrow();
  });
});
