import { describe, expect, it } from "vitest";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { anchoredDueAt, caseStage, findCircle, requirementState, validateTemplate, waitingFor, type TemplateTaskInput } from "./lifecycle-task-rules";

const t = (code: string | null, status = "COMPLETED", over = {}) => ({ code, status, ...over });
const task = (taskKey: string, over: Partial<TemplateTaskInput> = {}): TemplateTaskInput => ({
  taskKey, code: null, label: `Task ${taskKey}`, instructions: null, mandatory: true, neededBy: "COMPLETION", ownerKind: null, ownerId: null,
  requirementKeys: [], dependsOn: [], needsCheck: false, waivable: true, dueAnchor: null, dueOffsetDays: null, ...over,
});
const fact = (key: string, state: RequirementFact["state"]): RequirementFact => ({
  key, area: key.split(":")[0]!.toUpperCase() as RequirementFact["area"], label: key, state, reason: `${key} reason`, gates: ["AREA"], waitingOn: null, href: null,
});

describe("where a case stands", () => {
  it("finishes onboarding whose template has no contract or documents step", () => {
    expect(caseStage("onboarding", [t("ASSIGN_EQUIPMENT")])).toBe("COMPLETED");
  });
  it("counts a skipped step as settled", () => {
    expect(caseStage("onboarding", [t("ACTIVATE_CONTRACT"), t("COMPLETE_REQUIRED_DOCS", "SKIPPED"), t("PAYROLL_READINESS", "PENDING")])).toBe("MILESTONE");
  });
  it("stays open while no milestone is asked for and work remains", () => {
    expect(caseStage("onboarding", [t("ASSIGN_EQUIPMENT", "PENDING")])).toBe("OPEN");
  });
  it("does not clear a leaver who still has equipment, even when that is put off", () => {
    const rest = [t("CLOSE_CONTRACT"), t("FREEZE_EMPLOYEE_FILE"), t("REVOKE_ACCESS"), t("FINAL_PAY_CHECK", "PENDING")];
    expect(caseStage("offboarding", [...rest, t("RETURN_ASSETS", "PENDING", { deferredAt: new Date() })])).toBe("OPEN");
    expect(caseStage("offboarding", [...rest, t("RETURN_ASSETS")])).toBe("MILESTONE");
  });
  it("lets someone start with a task put off, but not finish", () => {
    expect(caseStage("onboarding", [t(null, "PENDING", { neededBy: "MILESTONE", deferredAt: new Date() })])).toBe("MILESTONE");
  });
  it("is not held up by optional tasks, however many", () => {
    expect(caseStage("onboarding", [t(null), t(null, "PENDING", { mandatory: false }), t(null, "PENDING", { mandatory: false })])).toBe("COMPLETED");
  });
});

describe("requirements", () => {
  it("settles only when every module says so", () => {
    expect(requirementState(["payroll:salary", "payroll:setup"], [fact("payroll:salary", "MET"), fact("payroll:setup", "MET")]).state).toBe("SETTLED");
    expect(requirementState(["payroll:salary"], [fact("payroll:salary", "OUTSTANDING")])).toMatchObject({ state: "UNSETTLED", reasons: ["payroll:salary reason"] });
    expect(requirementState(["payroll:salary"], [fact("payroll:salary", "AWAITING_CHECK")]).state).toBe("UNSETTLED");
  });
  it("never settles on silence or a failure", () => {
    expect(requirementState(["assets:receipt"], [])).toMatchObject({ state: "UNKNOWN", failed: false });
    expect(requirementState(["assets:return"], [fact("assets:unavailable", "UNKNOWN")])).toMatchObject({ state: "UNKNOWN", failed: true });
    expect(requirementState([], []).state).toBe("UNKNOWN");
  });
});

describe("due dates", () => {
  const openedAt = new Date("2026-12-13T15:00:00Z");
  it("counts from the start date, before or after", () => {
    expect(anchoredDueAt({ dueAnchor: "START", dueOffsetDays: -3 }, { openedAt, start: new Date("2027-01-02") })?.toISOString()).toBe("2026-12-30T23:59:59.000Z");
  });
  it("has no date when the start is not known, rather than a made-up one", () => {
    expect(anchoredDueAt({ dueAnchor: "START", dueOffsetDays: 5 }, { openedAt, start: null })).toBeNull();
  });
});

describe("templates", () => {
  it("accepts a sound one", () => {
    expect(validateTemplate("onboarding", "New staff", [task("a"), task("b", { dependsOn: ["a"], ownerKind: "ROLE", ownerId: "r", dueAnchor: "START", dueOffsetDays: 0 })])).toEqual([]);
  });
  it("finds a circle", () => {
    expect(findCircle([task("a", { dependsOn: ["c"] }), task("b", { dependsOn: ["a"] }), task("c", { dependsOn: ["b"] })])).toEqual(["Task a", "Task c", "Task b", "Task a"]);
    expect(findCircle([task("a", { dependsOn: ["a"] })])).not.toBeNull();
  });
  it.each([
    ["no required task", [task("a", { mandatory: false })]],
    ["a missing dependency", [task("a", { dependsOn: ["gone"] })]],
    ["required waiting for optional", [task("a", { dependsOn: ["b"] }), task("b", { mandatory: false })]],
    ["an owner with no department", [task("a", { ownerKind: "DEPARTMENT" })]],
    ["an exit requirement on onboarding", [task("a", { requirementKeys: ["assets:return"] })]],
    ["no tasks", []],
  ])("refuses %s", (_name, tasks) => {
    expect(validateTemplate("onboarding", "New staff", tasks)).not.toEqual([]);
  });
});

it("names what a task is waiting for", () => {
  const tasks = [{ ...t("ACTIVATE_CONTRACT", "PENDING"), label: "Contract" }, { ...t(null), taskKey: "x", label: "Done one" }];
  expect(waitingFor({ dependsOn: ["ACTIVATE_CONTRACT", "x"] }, tasks)).toEqual(["Contract"]);
});
