import { describe, expect, it } from "vitest";

import {
  canDecideOnHome,
  homeDecisionLeaveId,
  homeDecisionProbationId,
} from "@/src/core/dashboard/home-decision-model";

describe("home decision ids", () => {
  it("offers the panel for leave requests", () => {
    expect(homeDecisionLeaveId("leave-cmabc123")).toBe("cmabc123");
    expect(canDecideOnHome({ id: "leave-cmabc123", href: "/people/leave/cmabc123" })).toBe(true);
    for (const id of ["absence-x1", "contract-x1", "leave-", "leave-a/b", "payroll-open"]) {
      expect(canDecideOnHome({ id, href: "/x" })).toBe(false);
    }
  });

  it("offers it for a probation ending only when the item leads to the decision", () => {
    expect(homeDecisionProbationId("probation-cmc1")).toBe("cmc1");
    expect(homeDecisionProbationId("probation-leaver-cmc1")).toBeNull();
    expect(canDecideOnHome({ id: "probation-cmc1", href: "/people/employees/e1/contracts/cmc1/probation" })).toBe(true);
    // Someone who may not decide gets the contract page instead.
    expect(canDecideOnHome({ id: "probation-cmc1", href: "/people/employees/e1/contracts/cmc1" })).toBe(false);
    expect(canDecideOnHome({ id: "probation-leaver-cmc1", href: "/people/employees/e1/contracts/cmc1/probation" })).toBe(false);
  });
});
