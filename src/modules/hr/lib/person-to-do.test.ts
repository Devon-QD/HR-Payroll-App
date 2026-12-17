import { describe, expect, it } from "vitest";

import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { isNewStarter, personStage, personToDos } from "@/src/modules/hr/lib/person-to-do";

const TODAY = "2026-12-14";
const fact = (key: string, over: Partial<RequirementFact> = {}): RequirementFact => ({
  key, area: "DOCUMENTS", label: key, state: "OUTSTANDING", reason: null, gates: ["AREA"], waitingOn: "HR", href: `/x/${key}`, ...over,
});
const list = (facts: RequirementFact[], over: Partial<Parameters<typeof personToDos>[0]> = {}) =>
  personToDos({ employeeId: "e", today: TODAY, leaving: false, facts, missingDetails: [], openCases: [], canOpen: () => true, ...over });
const keys = (items: { key: string }[]) => items.map((item) => item.key);

describe("personToDos", () => {
  it("counts what holds something back, and keeps the rest apart", () => {
    const result = list([
      fact("documents"),
      fact("contract", { area: "EMPLOYMENT", state: "MET" }),
      fact("login", { area: "ACCESS", gates: [] }),
      fact("unchecked", { area: "PAYROLL", state: "UNKNOWN" }),
    ]);
    expect(keys(result.left)).toEqual(["unchecked", "documents"]);
    expect(keys(result.notes)).toEqual(["login"]);
    expect(keys(result.done)).toEqual(["contract"]);
  });

  it("raises probation only when its day is close, and a late review always", () => {
    const probation = (dueOn: string) => list([fact("probation", { area: "PROBATION", state: "AWAITING_CHECK", gates: [], dueOn })]);
    expect(keys(probation("2026-12-31").left)).toEqual(["probation"]);
    expect(keys(probation("2027-03-31").left)).toEqual([]);
    expect(keys(probation("2027-03-31").notes)).toEqual(["probation"]);
    expect(keys(list([fact("reviews", { area: "PROBATION", gates: [] })]).left)).toEqual(["reviews"]);
  });

  it("counts a day as close using the probation warning window", () => {
    const probation = (warningDays?: number) =>
      list([fact("probation", { area: "PROBATION", state: "AWAITING_CHECK", gates: [], dueOn: "2027-01-28" })], { warningDays });
    expect(keys(probation().left)).toEqual([]); // 45 days away, default 30
    expect(keys(probation(45).left)).toEqual(["probation"]);
    expect(keys(probation(14).notes)).toEqual(["probation"]);
  });

  it("adds missing personal details, but not an optional preferred name or for a leaver", () => {
    expect(list([], { missingDetails: ["preferred name", "emergency contact"] }).left).toMatchObject([{ key: "details:personal", detail: "Missing: emergency contact." }]);
    expect(list([], { missingDetails: ["preferred name"] }).left).toEqual([]);
    expect(list([], { missingDetails: ["emergency contact"], leaving: true }).left).toEqual([]);
  });

  it("puts an open checklist first, and counts what it asks for once", () => {
    const tasks = [{ status: "PENDING", requirementKeys: ["documents"] }, { status: "COMPLETED", requirementKeys: ["salary"] }, { status: "BLOCKED", requirementKeys: [] }];
    const { left } = list([fact("documents"), fact("salary")], { openCases: [{ kind: "onboarding", tasks }] });
    expect(keys(left)).toEqual(["case:onboarding", "salary"]);
    expect(left[0]).toMatchObject({ label: "Onboarding checklist", detail: "2 tasks left.", href: "/people/employees/e/lifecycle#onboarding" });
  });

  it("gives no link to a screen the viewer can't open", () => {
    expect(list([fact("salary", { href: "/payroll/employees/e" })], { canOpen: (href) => !href.startsWith("/payroll/") }).left[0]!.href).toBeNull();
  });
});

describe("personStage", () => {
  const base = { today: TODAY, employmentStatus: "ACTIVE", hireDate: "2026-07-01", leaving: null, joining: null, probation: null };
  const kind = (over: Partial<Parameters<typeof personStage>[0]>) => personStage({ ...base, ...over }).kind;
  it("says where they are", () => {
    expect(kind({})).toBe("WORKING");
    expect(kind({ probation: { endsOn: "2026-12-31", confirmed: false } })).toBe("PROBATION");
    expect(kind({ probation: { endsOn: "2026-12-31", confirmed: true } })).toBe("WORKING");
    expect(kind({ joining: { firstDay: null } })).toBe("JOINING");
    expect(kind({ hireDate: "2027-01-04" })).toBe("STARTING");
    expect(kind({ employmentStatus: "TERMINATED" })).toBe("LEFT");
    // Still settling their exit.
    expect(kind({ employmentStatus: "TERMINATED", leaving: { lastDay: "2026-12-10" } })).toBe("LEAVING");
  });
  it("invents no date", () => {
    expect(personStage({ ...base, hireDate: null }).dates).toBeNull();
    expect(personStage({ ...base, leaving: { lastDay: null } }).dates).toBe("No last day set");
  });
});

it("a new starter is somebody who began in the last three months, or will", () => {
  expect(isNewStarter("2027-01-04", TODAY)).toBe(true);
  expect(isNewStarter("2026-11-01", TODAY)).toBe(true);
  expect(isNewStarter("2026-07-01", TODAY)).toBe(false);
  expect(isNewStarter(null, TODAY)).toBe(false);
});
