import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ leave: [] as Array<{ where: { status?: unknown } }> }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    leaveRequest: {
      findMany: vi.fn(async (args: { where: { status?: unknown } }) => {
        calls.leave.push(args);
        if (calls.leave.length === 1) return [{ employeeId: "e1", leaveTypeId: "sick" }];
        return [
          {
            id: "r1",
            employeeId: "e1",
            leaveTypeId: "sick",
            startDate: new Date("2027-03-01T00:00:00Z"),
            endDate: new Date("2027-03-05T00:00:00Z"),
            requestedQuantity: { toString: () => "5" },
            leaveType: { name: "Sick leave", unit: "DAYS", category: "SICK", chargesWeekendBetween: null, paySteps: { steps: [{ days: 2, percent: 100 }], after: 50, count: "EACH_LEAVE" } },
          },
        ];
      }),
    },
    employeeLeaveBalance: { findMany: vi.fn(async () => []) },
  },
}));

import { loadSteppedLeave } from "@/src/modules/payroll/data/get-stepped-leave";

describe("stepped leave for a pay run", () => {
  beforeEach(() => {
    calls.leave = [];
  });

  it("reads recorded leave as well as approved (sick leave ends Recorded by default)", async () => {
    const groups = await loadSteppedLeave({
      employeeIds: ["e1"],
      periodStart: new Date("2027-03-01T00:00:00Z"),
      periodEnd: new Date("2027-03-31T00:00:00Z"),
    });
    expect(calls.leave).toHaveLength(2);
    for (const call of calls.leave) {
      expect(call.where.status).toEqual({ in: ["APPROVED", "RECEIVED"] });
    }
    expect(groups.get("e1")?.[0]?.leaveTypeName).toBe("Sick leave");
  });
});
