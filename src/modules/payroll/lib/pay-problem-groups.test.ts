import { describe, expect, it } from "vitest";

import { groupPayProblems } from "./pay-problem-groups";
import type { PayProblem } from "./pay-problems";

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
