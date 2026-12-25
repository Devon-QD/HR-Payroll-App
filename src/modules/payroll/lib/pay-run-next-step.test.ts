import { describe, expect, it } from "vitest";

import { groupPayProblems } from "./pay-problem-groups";
import type { PayProblem } from "./pay-problems";
import { payRunNextStep } from "./pay-run-next-step";

const problem = (over: Partial<PayProblem>): PayProblem => ({ code: "NO_TD1", severity: "check", employeeId: "a", name: "Rowan Cruz", reason: "No TD1.", fixHref: null, fixLabel: null, ...over });
const draft = (...problems: PayProblem[]) => payRunNextStep({ status: "DRAFT", groups: groupPayProblems(problems) });

describe("payRunNextStep", () => {
  it("names one person, and counts several", () => {
    expect(draft(problem({}))).toMatchObject({ step: 2, kind: "problems", title: "Look at 1 thing, then it can be approved", detail: "No TD1 recorded: Rowan Cruz." });
    expect(draft(problem({}), problem({ employeeId: "b", name: "Taylor Lane" })).detail).toBe("No TD1 recorded: 2 people.");
  });

  it("puts people who can't be paid first, counted once each", () => {
    const next = draft(problem({}), problem({ code: "NOT_READY", severity: "blocks", reason: "No bank account." }), problem({ code: "NOT_READY", severity: "blocks", reason: "No NIS number." }));
    expect(next.title).toBe("Fix 1 person who can't be paid");
    expect(next.detail).toBe("Can't be paid yet: Rowan Cruz. No TD1 recorded: Rowan Cruz.");
  });

  it("a note is not a problem", () => {
    expect(draft(problem({ code: "NIS_TOP_CLASS", severity: "info", employeeId: null, name: null }))).toMatchObject({ step: 3, kind: "approve" });
  });

  it("follows the run to the end", () => {
    const after = (status: string, payNext?: string) => payRunNextStep({ status, groups: [], payNext });
    expect(after("APPROVED")).toMatchObject({ step: 4, kind: "post" });
    expect(after("POSTED", "Prepare payment allocations")).toMatchObject({ step: 5, kind: "pay", detail: "Next: Prepare payment allocations" });
    expect(after("CLOSED")).toMatchObject({ kind: "done" });
    expect(after("CLOSED", "Track remittance")).toMatchObject({ kind: "pay", detail: "Track remittance" });
  });
});
