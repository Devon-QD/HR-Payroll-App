import { describe, expect, it } from "vitest";

import { onboardingStanding, registrationMethod, registrationProblems, requirementTasks } from "./registration";

const today = "2026-12-13";
const problems = (over: Record<string, string | string[]>) => Object.keys(registrationProblems({ registrationMethod: "EXISTING", hireDate: "2019-03-01", ...over }, today));

describe("ways of adding a person", () => {
  it("has no method for a Board member or an entry made before the choice", () => {
    expect(registrationMethod({ registrationMethod: "NEW", workforceCategory: "BOARD" })).toBeNull();
    expect(registrationMethod({ firstName: "Ana" })).toBeNull();
    expect(registrationProblems({ firstName: "Ana" }, today)).toEqual({});
  });
  it("asks since when someone has been in a job instead of guessing", () => {
    expect(problems({ departmentId: "d1" })).toEqual(["jobStartDate"]);
    expect(problems({ departmentId: "d1", jobStartDate: "2018-01-01" })).toEqual(["jobStartDate"]);
    expect(problems({ departmentId: "d1", jobStartDate: "2021-01-01" })).toEqual([]);
  });
  it("refuses a future hire date, a leaver's status and an odd number", () => {
    expect(problems({ hireDate: "2027-01-01" })).toEqual(["hireDate"]);
    expect(problems({ employmentStatus: "RETIRED" })).toEqual(["employmentStatus"]);
    expect(problems({ existingNumber: "12 34!" })).toEqual(["existingNumber"]);
  });
  it("needs something ticked, and someone chosen", () => {
    expect(problems({ registrationMethod: "PARTIAL", requirementKeys: "made:up" })).toEqual(["requirementKeys"]);
    expect(problems({ registrationMethod: "PARTIAL", requirementKeys: ["documents:required"] })).toEqual([]);
    expect(problems({ registrationMethod: "RETURNING" })).toEqual(["returningEmployeeId"]);
    expect(problems({ registrationMethod: "SOMETHING" })).toEqual(["registrationMethod"]);
  });
  it("makes one self-closing task for each thing that is missing", () => {
    expect(requirementTasks(["documents:required", "payroll:setup"]).map((t) => [t.requirementKeys, t.ownerKind])).toEqual([[["payroll:setup"], null], [["documents:required"], "EMPLOYEE"]]);
  });
});

describe("where onboarding stands", () => {
  const at = new Date("2026-06-01");
  const done = (day: string) => [{ status: "COMPLETED", completedAt: new Date(day) }];
  it.each([
    ["nobody said anything", [], null, "Not assessed"],
    ["HR said so", [], "BYPASSED", "No onboarding needed"],
    ["a case is open", [{ status: "OPEN", completedAt: null }], "BYPASSED", "In progress"],
    ["a cancelled case says nothing", [{ status: "CANCELLED", completedAt: null }], null, "Not assessed"],
    ["it was finished after HR asked for it", done("2026-07-01"), "RETROSPECTIVE_REQUIRED", "Completed"],
    ["HR asked for it again since", done("2026-05-01"), "RETROSPECTIVE_REQUIRED", "Onboarding still needed"],
  ])("%s", (_name, cases, standing, label) => {
    expect(onboardingStanding({ cases, standing, standingAt: standing ? at : null }).label).toBe(label);
  });
});
