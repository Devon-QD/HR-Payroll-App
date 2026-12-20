import { describe, expect, it } from "vitest";

import { DEFAULT_SICK_CASE_ALERTS, type SickCaseFacts } from "@/src/modules/hr/lib/sick-case-alerts";
import {
  inSickRegisterTab,
  matchesSickRegisterFilters,
  NOT_DECIDED_CLASS,
  parseSickRegisterTab,
  sickLeavePayRow,
  sickRegisterRow,
  summariseSickLeave,
  type SickRegisterCase,
} from "@/src/modules/hr/lib/sick-register";

const facts = (over: Partial<SickCaseFacts> = {}): SickCaseFacts => ({
  caseId: "c1",
  caseNumber: "SLC-2027-0001",
  employeeId: "e1",
  employeeName: "Ann Lee",
  lastDay: "2027-03-12",
  firstUndecided: null,
  undecidedDays: 0,
  decisionWaiting: false,
  reviewDue: null,
  certificateEnds: null,
  nisDeadline: "2027-03-08",
  nisClaimSent: true,
  ...over,
});

const day = (date: string, extended = false, quantity = 1) => ({ date, quantity, extended });

const base = (over: Partial<SickRegisterCase> = {}): SickRegisterCase => ({
  id: "c1",
  caseNumber: "SLC-2027-0001",
  status: "OPEN",
  employeeId: "e1",
  employeeName: "Ann Lee",
  employeeNumber: "E001",
  departmentId: "d1",
  departmentName: "Finance",
  policyId: "p1",
  policyName: "Standard",
  firstDay: "2027-03-01",
  requestIds: ["r1"],
  // Mon 1 – Fri 5 ordinary, Mon 8 – Fri 12 extended.
  days: [
    ...["01", "02", "03", "04", "05"].map((d) => day(`2027-03-${d}`)),
    ...["08", "09", "10", "11", "12"].map((d) => day(`2027-03-${d}`, true)),
  ],
  periods: [{ from: "2027-03-08", to: "2027-03-10", payClassName: "Full pay", colour: "#16a34a" }],
  facts: facts({ firstUndecided: "2027-03-11", undecidedDays: 2 }),
  ...over,
});

describe("sickRegisterRow", () => {
  it("counts ordinary, extended and undecided working days and names the pay class now", () => {
    const row = sickRegisterRow(base(), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);
    expect(row).toMatchObject({ ordinaryDays: 5, extendedDays: 5, undecidedDays: 2, lastDay: "2027-03-12", payClassNow: { name: "Full pay" } });
    expect(row.next).toMatchObject({ kind: "decide", dueOn: "2027-03-11", overdue: false });
    expect(inSickRegisterTab(row, "decide")).toBe(true);
    expect(inSickRegisterTab(row, "open")).toBe(true);
    expect(inSickRegisterTab(row, "closed")).toBe(false);
  });

  it("looks weeks ahead for the next thing, and flags a review that is due", () => {
    const later = sickRegisterRow(base({ facts: facts({ reviewDue: "2027-04-20" }) }), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);
    expect(later.next).toMatchObject({ kind: "review", dueOn: "2027-04-20" });
    expect(later.reviewOverdue).toBe(false);
    const due = sickRegisterRow(base({ facts: facts({ reviewDue: "2027-03-09", lastDay: "2027-03-20" }) }), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);
    expect(due.reviewOverdue).toBe(true);
    expect(inSickRegisterTab(due, "review")).toBe(true);
  });

  it("gives a closed case no next step and puts it under Closed only", () => {
    const row = sickRegisterRow(base({ status: "CLOSED", facts: facts({ decisionWaiting: true }) }), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);
    expect(row.next).toBeNull();
    expect(row.decisionWaiting).toBe(false);
    expect(inSickRegisterTab(row, "open")).toBe(false);
    expect(inSickRegisterTab(row, "decide")).toBe(false);
    expect(inSickRegisterTab(row, "closed")).toBe(true);
    expect(inSickRegisterTab(row, "all")).toBe(true);
  });
});

describe("register filters and tabs", () => {
  it("reads unknown tabs as Open", () => {
    expect(parseSickRegisterTab("review")).toBe("review");
    expect(parseSickRegisterTab("nope")).toBe("open");
    expect(parseSickRegisterTab(undefined)).toBe("open");
  });

  it("filters by department, policy and first day", () => {
    const row = { departmentId: "d1", policyId: "p1", firstDay: "2027-03-01" };
    expect(matchesSickRegisterFilters(row, {})).toBe(true);
    expect(matchesSickRegisterFilters(row, { departmentId: "d2" })).toBe(false);
    expect(matchesSickRegisterFilters(row, { policyId: "p2" })).toBe(false);
    expect(matchesSickRegisterFilters(row, { from: "2027-03-02" })).toBe(false);
    expect(matchesSickRegisterFilters(row, { to: "2027-02-28" })).toBe(false);
    expect(matchesSickRegisterFilters(row, { from: "2027-03-01", to: "2027-03-01" })).toBe(true);
  });
});

describe("summariseSickLeave", () => {
  it("totals days in the range by month, pay class and department, and who is off today", () => {
    const other = base({
      id: "c2",
      employeeId: "e2",
      departmentId: null,
      departmentName: null,
      // Ordinary half day in February, extended across the month end.
      days: [day("2027-02-26", false, 0.5), day("2027-03-01", true), day("2027-03-02", true)],
      periods: [],
    });
    const summary = summariseSickLeave([base(), other], "2027-02-01", "2027-03-10", "2027-03-09");
    expect(summary).toMatchObject({ cases: 2, people: 2, ordinaryDays: 5.5, extendedDays: 5, undecidedDays: 2, extendedToday: 1 });
    expect(summary.byMonth).toEqual([
      { month: "2027-02", ordinaryDays: 0.5, extendedDays: 0 },
      { month: "2027-03", ordinaryDays: 5, extendedDays: 5 },
    ]);
    expect(summary.byPayClass.map((c) => [c.name, c.days])).toEqual([
      ["Full pay", 3],
      [NOT_DECIDED_CLASS, 2],
    ]);
    expect(summary.byDepartment).toEqual([
      { name: "Finance", people: 1, cases: 1, ordinaryDays: 5, extendedDays: 3, undecidedDays: 0, extendedToday: 1 },
      { name: "No department", people: 1, cases: 1, ordinaryDays: 0.5, extendedDays: 2, undecidedDays: 2, extendedToday: 0 },
    ]);
  });

  it("leaves out cases with no day in the range", () => {
    expect(summariseSickLeave([base()], "2027-04-01", "2027-04-30", "2027-04-02")).toMatchObject({ cases: 0, people: 0, byMonth: [], byPayClass: [] });
  });
});

describe("sickLeavePayRow", () => {
  const row = sickRegisterRow(base(), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);

  it("adds up what the next payslip settles and NIS still to confirm or take off", () => {
    const pay = sickLeavePayRow(
      row,
      [
        { held: 500, difference: 300 },
        { held: 100, difference: -40.5 },
      ],
      [
        { status: "SUBMITTED", estimatedAmount: 120, confirmedAmount: null, pay: "NONE" },
        { status: "APPROVED", estimatedAmount: 80, confirmedAmount: 75, pay: "WAITING" },
        // Confirmed, but this leave type does not take the benefit off pay.
        { status: "APPROVED", estimatedAmount: 40, confirmedAmount: 40, pay: "NONE" },
        { status: "PAID", estimatedAmount: 50, confirmedAmount: 50, pay: "TAKEN" },
        { status: "REFUSED", estimatedAmount: 60, confirmedAmount: null, pay: "NONE" },
      ],
    );
    expect(pay).toMatchObject({ undecidedDays: 2, toSettle: 259.5, heldSoFar: 600, nisToConfirm: 1, nisEstimated: 120, nisToDeduct: 75 });
  });

  it("leaves out a closed case with nothing for pay to do", () => {
    const closed = sickRegisterRow(base({ status: "CLOSED" }), "2027-03-09", DEFAULT_SICK_CASE_ALERTS);
    expect(sickLeavePayRow(closed, [{ held: 500, difference: 0 }], [{ status: "PAID", estimatedAmount: null, confirmedAmount: 10, pay: "TAKEN" }])).toBeNull();
    expect(sickLeavePayRow(closed, [{ held: 500, difference: 12 }], [])).toMatchObject({ toSettle: 12, undecidedDays: 0 });
  });
});
