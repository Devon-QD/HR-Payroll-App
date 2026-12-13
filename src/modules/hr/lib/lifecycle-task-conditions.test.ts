import { describe, expect, it } from "vitest";

import { REQUIREMENT_CATALOGUE } from "@/src/core/lifecycle/requirement-catalogue";
import { STARTERS } from "@/src/modules/hr/lib/lifecycle-starters";
import { isFor, noCondition, parseCondition, tasksFor, taskSteps } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import { validateTemplate } from "@/src/modules/hr/lib/lifecycle-task-rules";

const person = { employmentType: "PERMANENT", departmentId: "d1", positionId: null, locationId: "l1" };
const base = { ...STARTERS[0]!.tasks[0]!, dependsOn: [] as string[] };

describe("who a task is for", () => {
  it("reads only lists of ids, and nothing chosen means everyone", () => {
    expect(parseCondition({ ...noCondition(), other: ["x"] })).toBeNull();
    expect(parseCondition("process.exit()")).toBeNull();
    expect(parseCondition({ departmentIds: ["d1", "d1", 4, ""] })).toEqual({ ...noCondition(), departmentIds: ["d1"] });
  });
  it("needs every filled-in list to match", () => {
    expect(isFor({ departmentIds: ["d1"], employmentTypes: ["PERMANENT"] }, person)).toBe(true);
    expect(isFor({ departmentIds: ["d1"], employmentTypes: ["INTERN"] }, person)).toBe(false);
  });
  it("never drops a task because something is not known", () => {
    expect(isFor({ positionIds: ["p1"] }, person)).toBe(true);
  });
  it("stops waiting for a task that was left out", () => {
    const tasks = [{ ...base, taskKey: "a", onlyWhen: { departmentIds: ["d2"] } }, { ...base, taskKey: "b", dependsOn: ["a"] }];
    expect(tasksFor(tasks, person).map((t) => [t.taskKey, t.dependsOn])).toEqual([["b", []]]);
  });
  it("refuses a template that could give somebody an empty case", () => {
    expect(validateTemplate("onboarding", "Interns", [{ ...base, onlyWhen: { ...noCondition(), employmentTypes: ["INTERN"] } }]).join()).toContain("empty case");
  });
});

it("puts tasks that can be done together in one step", () => {
  const t = (taskKey: string, dependsOn: string[] = []) => ({ taskKey, dependsOn });
  expect(taskSteps([t("c", ["a", "b"]), t("a"), t("b"), t("d", ["c"])]).map((s) => s.map((x) => x.taskKey))).toEqual([["a", "b"], ["c"], ["d"]]);
});

it.each(STARTERS)("$name can be published as it is", (starter) => {
  expect(validateTemplate(starter.kind, starter.name, starter.tasks)).toEqual([]);
  const known = REQUIREMENT_CATALOGUE[starter.kind].map((r) => r.key);
  expect(starter.tasks.flatMap((t) => t.requirementKeys).every((k) => known.includes(k))).toBe(true);
});
