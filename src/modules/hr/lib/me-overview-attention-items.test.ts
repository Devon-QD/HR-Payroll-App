import { describe, expect, it } from "vitest";

import { buildMeOverviewAttentionItems } from "@/src/modules/hr/lib/me-overview-attention-items";

describe("buildMeOverviewAttentionItems", () => {
  it("returns empty when nothing to surface", () => {
    expect(buildMeOverviewAttentionItems({})).toEqual([]);
  });

  it("builds pending ack, leave hint, and payslip pulse", () => {
    const items = buildMeOverviewAttentionItems({
      pendingCorrespondenceCount: 2,
      canRequestLeave: true,
      leaveBalances: [
        {
          leaveTypeId: "type-1",
          leaveTypeName: "Vacation",
          leaveTypeCode: "VAC",
          entitlement: "15",
          availableBalance: "8",
          reserved: "0",
          approved: "0",
          taken: "7",
          cycleEnd: "2026-12-31",
        },
      ],
      mostRecentPayslipHref: "/me/payslip",
      mostRecentPayslipPeriodLabel: "November 2026 (posted)",
      mostRecentPayslipIsPosted: true,
    });

    expect(items.map((item) => item.key)).toEqual([
      "pending-acks",
      "leave-balance",
      "payslip",
    ]);
    expect(items[0]?.href).toBe("/me/documents");
    expect(items[1]?.href).toBe("/me/leave");
    expect(items[2]?.href).toBe("/me/payslip");
  });

  it("never includes HR lifecycle or file-checklist keys", () => {
    const keys = buildMeOverviewAttentionItems({
      pendingCorrespondenceCount: 1,
      canRequestLeave: true,
      leaveBalances: [
        {
          leaveTypeId: "type-1",
          leaveTypeName: "Vacation",
          leaveTypeCode: "VAC",
          entitlement: "15",
          availableBalance: "8",
          reserved: "0",
          approved: "0",
          taken: "7",
          cycleEnd: "2026-12-31",
        },
      ],
      mostRecentPayslipHref: "/me/payslip",
      mostRecentPayslipPeriodLabel: "November 2026 (posted)",
      mostRecentPayslipIsPosted: true,
    }).map((item) => item.key);

    expect(keys).not.toContain("offboarding");
    expect(keys).not.toContain("onboarding");
    expect(keys).not.toContain("file-incomplete");
    expect(keys).not.toContain("probation");
  });

  it("prefers forfeiture over generic leave balance hint", () => {
    const items = buildMeOverviewAttentionItems({
      canRequestLeave: true,
      leaveBalances: [
        {
          leaveTypeId: "type-1",
          leaveTypeName: "Vacation",
          leaveTypeCode: "VAC",
          entitlement: "15",
          availableBalance: "5",
          reserved: "0",
          approved: "0",
          taken: "10",
          cycleEnd: "2026-12-31",
        },
      ],
      vacationForfeitureWarning: {
        message: "Use vacation before contract end.",
        contractEndDateIso: "2026-12-31",
        availableDays: 5,
        daysUntilEnd: 12,
        isUrgent: false,
      },
    });

    expect(items.map((item) => item.key)).toEqual(["vacation-forfeiture"]);
  });
});
