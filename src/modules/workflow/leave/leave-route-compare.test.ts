import { describe, expect, it } from "vitest";

import type { ResolvedRouteStep } from "@/src/modules/workflow/lib/engine-types";
import { compareLeaveRoutes } from "@/src/modules/workflow/leave/leave-route-compare";

function engineStep(over: Partial<ResolvedRouteStep>): ResolvedRouteStep {
  return {
    sequence: 1,
    action: "APPROVE",
    assigneeRule: "REPORTING_LINE",
    label: null,
    routeSource: "POSITION_CHAIN",
    assignee: { userId: "u-mgr", employeeId: "e-mgr", positionId: "mgr", positionTitle: "Manager", name: "Mgr", email: null },
    capabilityCode: null,
    originalAssigneeUserId: null,
    delegationId: null,
    delegationKind: null,
    notes: [],
    reminderAfterHours: null,
    escalateAfterHours: null,
    ...over,
  };
}

describe("compareLeaveRoutes: away cover", () => {
  it("explains a step sent up the chart because the approver is away", () => {
    const comparison = compareLeaveRoutes({
      legacy: [{ sequence: 1, action: "APPROVE", assigneeUserId: "u-sup", isPool: false, capabilityCode: null, decided: false }],
      engine: {
        ok: true,
        steps: [
          engineStep({
            originalAssigneeUserId: "u-sup",
            notes: ["Sup is away and has no alternate: sent to Mgr (Manager)."],
          }),
        ],
      },
    });
    expect(comparison.agrees).toBe(false);
    expect(comparison.explained).toBe(true);
    expect(comparison.differences[0]!.code).toBe("AWAY_COVER");
  });

  it("still flags a different approver with no reason", () => {
    const comparison = compareLeaveRoutes({
      legacy: [{ sequence: 1, action: "APPROVE", assigneeUserId: "u-sup", isPool: false, capabilityCode: null, decided: false }],
      engine: { ok: true, steps: [engineStep({})] },
    });
    expect(comparison.explained).toBe(false);
  });
});
