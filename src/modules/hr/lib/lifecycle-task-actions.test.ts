import { describe, expect, it } from "vitest";

import {
  resolveOffboardingTaskAction,
  resolveOnboardingTaskAction,
} from "@/src/modules/hr/lib/lifecycle-task-actions";

describe("lifecycle task actions", () => {
  it("routes draft contract and activate to the right places", () => {
    expect(resolveOnboardingTaskAction("CREATE_DRAFT_CONTRACT", "e1")).toEqual({
      label: "Create draft contract",
      href: "/people/employees/e1/contracts/new",
    });

    expect(
      resolveOnboardingTaskAction("ACTIVATE_CONTRACT", "e1", {
        activatableContractId: "c9",
      }),
    ).toEqual({
      label: "Open contract to activate",
      href: "/people/employees/e1/contracts/c9",
    });
  });

  it("routes final pay check to the gratuity queue", () => {
    expect(resolveOffboardingTaskAction("FINAL_PAY_CHECK", "e1")).toEqual({
      label: "Open gratuity queue",
      href: `/payroll/gratuity?year=${new Date().getUTCFullYear()}`,
    });
  });

  it("routes asset assign/return to the employee assets tab", () => {
    expect(resolveOnboardingTaskAction("ASSIGN_EQUIPMENT", "e1")).toEqual({
      label: "Assign from pool",
      href: "/people/employees/e1/assets",
    });
    expect(resolveOffboardingTaskAction("RETURN_ASSETS", "e1")).toEqual({
      label: "Return assets",
      href: "/people/employees/e1/assets",
    });
  });
});
