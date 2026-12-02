import { describe, expect, it } from "vitest";

import {
  buildLeaveStepAssigneeNotification,
  buildSickLeaveReceivedNotification,
  buildVacationApprovedNotification,
  buildVacationRejectedNotification,
} from "@/src/modules/hr/lib/leave-pipeline-notification-messages";

const baseRequest = {
  leaveTypeName: "Sick leave",
  requestNumber: "LR-20260115-0001",
  startDate: "2026-02-01",
  endDate: "2026-02-03",
  chargeableDays: "3",
};

describe("buildSickLeaveReceivedNotification", () => {
  it("states HR recorded/received the absence, not vacation approval", () => {
    const copy = buildSickLeaveReceivedNotification({
      ...baseRequest,
      remainingBalance: "7",
      cycleStart: "2026-01-01",
      cycleEnd: "2026-12-31",
    });

    expect(copy.title).toBe("Sick leave recorded");
    expect(copy.message).toContain("HR has recorded");
    expect(copy.message).toContain("received and recorded");
    expect(copy.message).toContain("not a vacation approval");
    expect(copy.message).toContain("3 chargeable day(s)");
    expect(copy.message).toContain("Remaining balance: 7 day(s)");
    expect(copy.message).toContain("1 Jan 2026 – 31 Dec 2026");
    expect(copy.message).not.toMatch(/approved/i);
    expect(copy.emailSubject).toContain("Sick leave recorded");
  });

  it("omits balance/period clauses when unavailable", () => {
    const copy = buildSickLeaveReceivedNotification(baseRequest);
    expect(copy.message).not.toContain("Remaining balance");
    expect(copy.message).not.toContain("Entitlement period");
  });
});

describe("buildVacationApprovedNotification", () => {
  it("includes days, remaining balance, and entitlement period", () => {
    const copy = buildVacationApprovedNotification({
      leaveTypeName: "Annual vacation",
      requestNumber: "LR-20260115-0002",
      startDate: "2026-03-10",
      endDate: "2026-03-14",
      chargeableDays: "5",
      remainingBalance: "9.5",
      cycleStart: "2025-07-01",
      cycleEnd: "2026-06-30",
    });

    expect(copy.title).toBe("Vacation approved · 5 day(s) deducted");
    expect(copy.message).toContain("was approved and verified by HR");
    expect(copy.message).toContain("5 day(s) deducted from your");
    expect(copy.emailSubject).toContain("5 day(s) deducted");
    expect(copy.message).toContain("Remaining balance: 9.5 day(s)");
    expect(copy.message).toContain("1 Jul 2025 – 30 Jun 2026");
    expect(copy.emailSubject).toMatch(/^Approved ·/);
  });
});

describe("buildVacationRejectedNotification", () => {
  it("includes the mandatory rejection reason", () => {
    const copy = buildVacationRejectedNotification({
      leaveTypeName: "Annual vacation",
      requestNumber: "LR-20260115-0003",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      chargeableDays: "5",
      reason: "Peak operational period",
    });

    expect(copy.title).toBe("Vacation rejected");
    expect(copy.message).toContain("was rejected");
    expect(copy.message).toContain("Reason: Peak operational period");
    expect(copy.emailSubject).toMatch(/^Rejected ·/);
  });
});

describe("buildLeaveStepAssigneeNotification", () => {
  it("builds acknowledge your-turn copy", () => {
    const copy = buildLeaveStepAssigneeNotification({
      stepKind: "ACKNOWLEDGE",
      employeeDisplayName: "Ada Lovelace",
      leaveTypeName: "Sick leave",
      requestNumber: "LR-1",
      startDate: "2026-02-01",
      endDate: "2026-02-02",
      chargeableDays: "2",
    });

    expect(copy.title).toBe("Leave acknowledgement required");
    expect(copy.message).toContain("your turn to acknowledge");
    expect(copy.message).toContain("Ada Lovelace");
  });

  it("builds approve your-turn copy", () => {
    const copy = buildLeaveStepAssigneeNotification({
      stepKind: "APPROVE",
      employeeDisplayName: "Ada Lovelace",
      leaveTypeName: "Annual vacation",
      requestNumber: "LR-2",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      chargeableDays: "3",
    });

    expect(copy.title).toBe("Leave approval required");
    expect(copy.message).toContain("your turn to approve or reject");
  });
});
