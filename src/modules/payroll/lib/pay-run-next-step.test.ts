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

  it("names who can approve it", () => {
    const clean = (approvers?: string[]) => payRunNextStep({ status: "DRAFT", groups: [], approvers }).detail;
    expect(clean(["Maya Chen"])).toBe("No problems found. Maya Chen can approve it.");
    expect(clean([])).toBe("No problems found. A second person approves it.");
  });

  it("a note is not a problem", () => {
    expect(draft(problem({ code: "NIS_TOP_CLASS", severity: "info", employeeId: null, name: null }))).toMatchObject({ step: 3, kind: "approve" });
  });

  const facts = { prepared: true, paymentCount: 12, markedSent: true, sentBy: null, sentAt: null, postedCount: 12, releasedCount: 12, unreleasedCount: 0, emailsPending: 0 };
  const after = (status: string, over: Partial<typeof facts> = {}) => payRunNextStep({ status, groups: [], pay: { ...facts, ...over } });

  it("goes through the bank, the payslips and closing in order", () => {
    expect(after("APPROVED")).toMatchObject({ step: 4, kind: "post" });
    expect(after("POSTED", { prepared: false, markedSent: false })).toMatchObject({ step: 5, title: "Prepare the payments", tab: "payments" });
    expect(after("POSTED", { markedSent: false })).toMatchObject({ step: 5, title: "Send the payments to the bank", tab: "payments" });
    expect(after("POSTED", { releasedCount: 3, unreleasedCount: 9 })).toMatchObject({ step: 6, kind: "release", tab: "payslips" });
    expect(after("POSTED", { emailsPending: 2 })).toMatchObject({ step: 7, kind: "close", title: "Payslips are released", detail: "2 emails still going out. Close the run once they are sent, or sooner if you give a reason." });
    expect(after("POSTED")).toMatchObject({ step: 7, kind: "close" });
    expect(after("RECONCILED", { markedSent: false })).toMatchObject({ step: 7, kind: "close" });
  });

  it("a closed run has nothing left, except what is owed to the tax offices", () => {
    expect(after("CLOSED")).toMatchObject({ kind: "done", title: "Nothing left to do" });
    expect(payRunNextStep({ status: "CLOSED", groups: [], pay: facts, remitNext: "pay PAYE" })).toMatchObject({ kind: "done", detail: "Still to do outside the run: pay PAYE." });
  });

  it("still says something useful when the payments can't be read", () => {
    expect(payRunNextStep({ status: "POSTED", groups: [] })).toMatchObject({ step: 5, tab: "payments" });
  });
});
