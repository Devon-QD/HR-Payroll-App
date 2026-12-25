import { describe, expect, it } from "vitest";

import { groupPayProblems, netPayChangeReason } from "./pay-problem-groups";
import type { PayProblem } from "./pay-problems";
import type { PayRunChangeDigest } from "./pay-run-change-digest";

const problem = (over: Partial<PayProblem>): PayProblem => ({
  code: "NO_TD1",
  severity: "check",
  employeeId: "a",
  name: "Person A",
  reason: "No TD1.",
  fixHref: null,
  fixLabel: null,
  ...over,
});

const digest: PayRunChangeDigest = {
  netVarianceCount: 0,
  netVarianceTotalDelta: 0,
  newPayeeCount: 0,
  softWarningEmployeeCount: 0,
  excludedCount: 0,
  categories: [
    { key: "statutory", label: "x", employeeCount: 1, examples: [{ employeeId: "a", employeeName: "Person A", detail: "PAYE started: $0.00 → $950.00" }] },
    { key: "overtime", label: "x", employeeCount: 1, examples: [{ employeeId: "a", employeeName: "Person A", detail: "Overtime · 500.00" }] },
    { key: "overrides", label: "x", employeeCount: 1, examples: [{ employeeId: "b", employeeName: "Person B", detail: "PAYE · Override" }] },
  ],
};
const flag = (employeeId: string, reason: "NEW" | "ABSOLUTE") => ({
  employeeId, employeeName: employeeId, priorNet: 1, currentNet: 2, deltaNet: 1, reason, requiresExplanation: true,
});

describe("groupPayProblems", () => {
  it("puts what stops the run first, then net pay, and keeps every problem", () => {
    const problems = [
      problem({}),
      problem({ employeeId: "b", name: "Person B" }),
      problem({ code: "NET_PAY_CHANGE", reason: "Net pay moved." }),
      problem({ code: "NOT_READY", severity: "blocks", reason: "No bank account." }),
      problem({ code: "NIS_TOP_CLASS", severity: "info", employeeId: null, name: null }),
    ];
    const groups = groupPayProblems(problems);
    expect(groups.map((g) => g.code)).toEqual(["NOT_READY", "NET_PAY_CHANGE", "NO_TD1", "NIS_TOP_CLASS"]);
    expect(groups.map((g) => g.people)).toEqual([1, 1, 2, 0]);
    expect(groups.flatMap((g) => g.problems)).toHaveLength(problems.length);
  });

  it("says a shared reason once, and keeps different reasons apart", () => {
    const same = groupPayProblems([problem({}), problem({ employeeId: "b" })]);
    expect(same[0]!.sharedReason).toBe("No TD1.");
    const different = groupPayProblems([problem({}), problem({ employeeId: "b", reason: "Other." })]);
    expect(different[0]!.sharedReason).toBeNull();
  });

  it("counts a person with two problems of one kind once", () => {
    expect(groupPayProblems([problem({}), problem({ reason: "Other." })])[0]!.people).toBe(1);
  });
});

describe("netPayChangeReason", () => {
  it("names what changed, and says when it isn't known", () => {
    expect(netPayChangeReason(flag("a", "ABSOLUTE"), digest)).toBe("PAYE started, Overtime");
    expect(netPayChangeReason(flag("a", "NEW"), digest)).toBe("First pay here");
    expect(netPayChangeReason(flag("b", "ABSOLUTE"), digest)).toBe("Check the payslip");
  });
});
