import { describe, expect, it } from "vitest";

import {
  isLeaveOnBehalfTargetAllowed,
  resolveLeaveOnBehalfScope,
} from "@/src/modules/hr/lib/leave-request-mode";

describe("resolveLeaveOnBehalfScope", () => {
  it("lets HR apply for anyone", () => {
    const scope = resolveLeaveOnBehalfScope({
      canManageLeave: true,
      canApproveLeave: false,
      directReportEmployeeIds: [],
    });

    expect(scope).toEqual({ kind: "all" });
    expect(isLeaveOnBehalfTargetAllowed(scope, "anyone")).toBe(true);
  });

  it("limits a supervisor to their direct reports", () => {
    const scope = resolveLeaveOnBehalfScope({
      canManageLeave: false,
      canApproveLeave: true,
      directReportEmployeeIds: ["report-1", "report-2"],
    });

    expect(scope.kind).toBe("team");
    expect(isLeaveOnBehalfTargetAllowed(scope, "report-1")).toBe(true);
    expect(isLeaveOnBehalfTargetAllowed(scope, "someone-else")).toBe(false);
  });

  it("gives an approver without direct reports nobody", () => {
    const scope = resolveLeaveOnBehalfScope({
      canManageLeave: false,
      canApproveLeave: true,
      directReportEmployeeIds: [],
    });

    expect(scope).toEqual({ kind: "none" });
    expect(isLeaveOnBehalfTargetAllowed(scope, "report-1")).toBe(false);
  });

  it("gives someone with direct reports but no approval right nobody", () => {
    const scope = resolveLeaveOnBehalfScope({
      canManageLeave: false,
      canApproveLeave: false,
      directReportEmployeeIds: ["report-1"],
    });

    expect(scope).toEqual({ kind: "none" });
  });
});
