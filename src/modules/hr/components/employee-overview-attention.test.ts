import { describe, expect, it } from "vitest";

import {
  attentionItemCountLabel,
  buildEmployeeOverviewAttentionItems,
} from "@/src/modules/hr/components/employee-overview-attention-items";

describe("buildEmployeeOverviewAttentionItems", () => {
  it("returns empty when nothing needs attention", () => {
    expect(
      buildEmployeeOverviewAttentionItems({
        employeeId: "e1",
        documentsHref: "/people/employees/e1/documents",
        contractHref: null,
      }),
    ).toEqual([]);
  });

  it("links file gaps, probation, and lifecycle rows", () => {
    const items = buildEmployeeOverviewAttentionItems({
      employeeId: "e1",
      documentsHref: "/people/employees/e1/documents",
      contractHref: "/people/employees/e1/contracts/c1",
      fileCompleteness: {
        completeCount: 2,
        totalCount: 5,
        isComplete: false,
        missingLabels: ["NIS number on employee record"],
      },
      probation: {
        phase: "active",
        daysUntilEnd: 12,
        label: "Probation ends in 12 days",
      },
      lifecycle: { onboardingOpen: 1, offboardingOpen: 0 },
      suggestions: [
        {
          code: "ACTIVE_CONTRACT",
          label: "Activate employment contract",
          reason: "Payroll needs a live contract.",
        },
      ],
    });

    expect(items.map((item) => item.key)).toEqual([
      "file-incomplete",
      "probation",
      "onboarding",
      "suggest-ACTIVE_CONTRACT-Activate employment contract",
    ]);
    expect(items.find((item) => item.key === "probation")?.href).toBe(
      "/people/employees/e1/contracts/c1",
    );
    expect(items.find((item) => item.key === "onboarding")?.href).toBe(
      "/people/employees/e1/lifecycle#onboarding",
    );
    expect(attentionItemCountLabel(items.length)).toBe("4 items");
  });
});

describe("attentionItemCountLabel", () => {
  it("pluralizes item counts for the compact trigger", () => {
    expect(attentionItemCountLabel(1)).toBe("1 item");
    expect(attentionItemCountLabel(3)).toBe("3 items");
  });
});
