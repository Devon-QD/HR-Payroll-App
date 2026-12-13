import { describe, expect, it } from "vitest";

import { judge, stagesFromSteps, withTopOfLine } from "./activation";

const a = { id: "a", text: "A" }, b = { id: "b", text: "B" }, pool = { id: "pool", text: "pool" };
const none = { cover: false, consolidated: false };

describe("moving to the governance engine", () => {
  it("judges each pair of routes", () => {
    expect(judge([a, pool], [a, pool], none)).toBe("SAME");
    expect(judge([a, pool], [b, pool], none)).toBe("DIFFERENT");
    expect(judge([a, pool], [b, pool], { ...none, cover: true })).toBe("COVER");
    expect(judge([a, a, pool], [a, pool], { ...none, consolidated: true })).toBe("ONE_SIGNATURE");
    expect(judge([a, b], [a], { ...none, consolidated: true })).toBe("DIFFERENT");
    expect(judge([a], null, none)).toBe("BLOCKED");
    expect(judge(null, null, none)).toBe("NO_ROUTE_EITHER");
  });

  const step = (sequence: number, assigneeRule: "REPORTING_LINE" | "HIGHER_REPORTING_LINE" | "CAPABILITY_POOL", action: "APPROVE" | "ACKNOWLEDGE" = "APPROVE") => ({ sequence, action, assigneeRule, positionId: null, capabilityCode: assigneeRule === "CAPABILITY_POOL" ? "leave.manage" : null, label: null });

  it("keeps the actions and climbs one level per reporting step", () => {
    const stages = stagesFromSteps([step(2, "HIGHER_REPORTING_LINE"), step(1, "REPORTING_LINE"), step(3, "CAPABILITY_POOL", "ACKNOWLEDGE")]);
    expect(stages.map((s) => s.selector)).toEqual([{ kind: "RELATIONSHIP", contextCode: null, level: 1 }, { kind: "RELATIONSHIP", contextCode: null, level: 2 }, { kind: "CAPABILITY", capabilityCode: "leave.manage" }]);
    expect(stages.map((s) => s.action)).toEqual(["APPROVE", "APPROVE", "ACKNOWLEDGE"]);
  });

  it("uses HR only where nobody stands above and the request would be held", () => {
    const stages = stagesFromSteps([step(1, "REPORTING_LINE"), step(2, "CAPABILITY_POOL")]);
    const route = { ok: true, steps: [{ routeSource: "HR_FALLBACK", capabilityCode: "leave.manage" }, { routeSource: "CAPABILITY_POOL", capabilityCode: "leave.manage" }] } as unknown as Parameters<typeof withTopOfLine>[2];
    expect(withTopOfLine(stages, new Set(["stage1"]), route)[0]!.selector).toEqual({ kind: "CAPABILITY", capabilityCode: "leave.manage" });
    expect(withTopOfLine(stages, new Set(), route)[0]).toBe(stages[0]);
  });
});
