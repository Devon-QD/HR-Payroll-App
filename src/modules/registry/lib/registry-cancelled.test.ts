import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_STATUSES, ISSUANCE_STATUSES, isCancelledOrVoided } from "./registry-rules";

describe("cancelled or voided references", () => {
  it("are told apart by the issue status, which is what cancelling changes", () => {
    expect(isCancelledOrVoided("CANCELLED")).toBe(true);
    expect(isCancelledOrVoided("VOIDED")).toBe(true);
    for (const s of ISSUANCE_STATUSES.filter((s) => s !== "CANCELLED" && s !== "VOIDED")) expect(isCancelledOrVoided(s)).toBe(false);
  });

  it("are not looked for in the admin status, which has no cancelled value", () => {
    expect((ADMIN_STATUSES as readonly string[]).includes("CANCELLED")).toBe(false);
    const src = readFileSync(path.join(__dirname, "../services/registry-requisitions.ts"), "utf8");
    expect(src).not.toMatch(/adminStatus\s*===\s*"CANCELLED"/);
    expect(src).toMatch(/isCancelledOrVoided\(record\.issuanceStatus\)/);
  });
});
