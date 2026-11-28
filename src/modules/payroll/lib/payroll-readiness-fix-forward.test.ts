import { describe, expect, it } from "vitest";

import {
  buildReadinessFixForwardGroups,
  isBankingReadinessIssue,
} from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";

describe("buildReadinessFixForwardGroups", () => {
  it("groups the same banking blocker across people and promotes bulk import", () => {
    const groups = buildReadinessFixForwardGroups([
      {
        employeeId: "a",
        isReady: false,
        blockingIssues: [
          "No payment instruction on file for bank transfer.",
        ],
      },
      {
        employeeId: "b",
        isReady: false,
        blockingIssues: [
          "No payment instruction on file for bank transfer.",
          "NIS number missing.",
        ],
      },
      {
        employeeId: "c",
        isReady: true,
        blockingIssues: [],
      },
    ]);

    const banking = groups.find(
      (group) =>
        group.issue === "No payment instruction on file for bank transfer.",
    );
    expect(banking?.count).toBe(2);
    expect(banking?.bulkHref).toBe("/payroll/payment-instructions/import");
    expect(banking?.id).toBe("banking");

    const nis = groups.find((group) => group.issue === "NIS number missing.");
    expect(nis?.count).toBe(1);
    expect(nis?.id).toBe("identity");
    expect(nis?.bulkHref).toBeNull();
  });

  it("classifies salary blockers as compensation", () => {
    const groups = buildReadinessFixForwardGroups([
      {
        employeeId: "a",
        isReady: false,
        blockingIssues: ["Current contract has no base salary."],
      },
    ]);
    expect(groups[0]?.id).toBe("compensation");
  });
});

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
