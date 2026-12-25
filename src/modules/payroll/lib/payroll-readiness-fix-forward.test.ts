import { describe, expect, it } from "vitest";

import { isBankingReadinessIssue } from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";

describe("isBankingReadinessIssue", () => {
  it("detects banking wording", () => {
    expect(
      isBankingReadinessIssue(
        "Each ACH payment instruction needs an account holder name (ACH Individual Name).",
      ),
    ).toBe(true);
    expect(isBankingReadinessIssue("NIS number missing.")).toBe(false);
  });
});
