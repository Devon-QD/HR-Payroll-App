import { describe, expect, it } from "vitest";

import {
  canDecideOnHome,
  homeDecisionChangeId,
  homeDecisionContractId,
  homeDecisionLeaveId,
  homeDecisionProbationId,
  homeDecisionStockRequestId,
  homeDecisionTaskId,
} from "@/src/core/dashboard/home-decision-model";

describe("home decision ids", () => {
  it("offers the panel for leave requests", () => {
    expect(homeDecisionLeaveId("leave-cmabc123")).toBe("cmabc123");
    expect(canDecideOnHome({ id: "leave-cmabc123", href: "/people/leave/cmabc123" })).toBe(true);
    for (const id of ["absence-x1", "contracts", "leave-", "leave-a/b", "payroll-open"]) {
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

  it("offers it for one personal details change, not the list of the rest", () => {
    expect(homeDecisionChangeId("change-cmr1")).toBe("cmr1");
    expect(canDecideOnHome({ id: "change-cmr1", href: "/people/change-requests" })).toBe(true);
    for (const id of ["change-requests-personal", "change-requests-bank", "change-"]) {
      expect(homeDecisionChangeId(id)).toBeNull();
      expect(canDecideOnHome({ id, href: "/people/change-requests" })).toBe(false);
    }
  });

  it("offers it for one joining or leaving task, not the unassigned count", () => {
    expect(homeDecisionTaskId("lifecycle-cmt1")).toBe("cmt1");
    expect(canDecideOnHome({ id: "lifecycle-cmt1", href: "/people/employees/e1/lifecycle" })).toBe(true);
    expect(homeDecisionTaskId("lifecycle-unassigned")).toBeNull();
    expect(canDecideOnHome({ id: "lifecycle-unassigned", href: "/people/lifecycle" })).toBe(false);
  });

  it("offers it for a contract ending, not the contracts summary", () => {
    expect(homeDecisionContractId("contract-cmk1")).toBe("cmk1");
    expect(canDecideOnHome({ id: "contract-cmk1", href: "/people/employees/e1/contracts/cmk1" })).toBe(true);
    for (const id of ["contracts", "contract-", "contract-a/b"]) {
      expect(homeDecisionContractId(id)).toBeNull();
      expect(canDecideOnHome({ id, href: "/contracts" })).toBe(false);
    }
  });

  it("offers it for one stock request, not reorder reminders or the rest", () => {
    expect(homeDecisionStockRequestId("stockreq-cms1")).toBe("cms1");
    expect(canDecideOnHome({ id: "stockreq-cms1", href: "/assets/inventory/requests/cms1" })).toBe(true);
    for (const id of ["stock-cmi1", "stock-more", "stock-requests", "stockreq-"]) {
      expect(canDecideOnHome({ id, href: "/assets?part=supplies" })).toBe(false);
    }
  });
});
