import { describe, expect, it } from "vitest";

import { canDecideOnHome, homeDecisionLeaveId } from "@/src/core/dashboard/home-decision-model";

describe("home decision ids", () => {
  it("offers the panel for leave requests only", () => {
    expect(homeDecisionLeaveId("leave-cmabc123")).toBe("cmabc123");
    expect(canDecideOnHome("leave-cmabc123")).toBe(true);
    for (const id of ["absence-x1", "probation-x1", "contract-x1", "leave-", "leave-a/b", "payroll-open"]) {
      expect(canDecideOnHome(id)).toBe(false);
    }
  });
});
