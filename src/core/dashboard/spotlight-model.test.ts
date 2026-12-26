import { describe, expect, it } from "vitest";

import {
  addDaysIso,
  buildComingUp,
  describeHeadcount,
  describePayroll,
  grossSentence,
  joinNames,
  headcountAt,
  mondayOf,
  monthEndsBack,
  quietMorningLine,
} from "@/src/core/dashboard/spotlight-model";

describe("spotlight dates", () => {
  it("finds the Monday of a week, Sundays included", () => {
    expect(mondayOf("2026-12-10")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("lists month ends oldest first, the current month ending today", () => {
    const months = monthEndsBack("2026-12-10", 3);
    expect(months.map((month) => month.end)).toEqual(["2026-10-31", "2026-11-30", "2026-12-10"]);
    expect(monthEndsBack("2026-03-15", 4)[0]!.end).toBe("2025-12-31");
  });
});

describe("headcount", () => {
  const rows = [
    { hireDate: "2025-01-01", terminationDate: null, isArchived: false },
    { hireDate: "2026-11-15", terminationDate: null, isArchived: false },
    { hireDate: "2024-05-01", terminationDate: "2026-10-31", isArchived: true },
    { hireDate: "2024-05-01", terminationDate: null, isArchived: true },
  ];

  it("counts people hired by the date and not yet gone", () => {
    expect(headcountAt(rows, "2026-10-30")).toBe(2);
    expect(headcountAt(rows, "2026-11-30")).toBe(2);
    expect(headcountAt(rows, "2026-11-01")).toBe(1);
  });

  it("describes who joined and left", () => {
    expect(describeHeadcount({ joined: 3, left: 1 })).toBe("3 joined this year, 1 left.");
    expect(describeHeadcount({ joined: 0, left: 0 })).toBe("Nobody has joined or left this year.");
  });

  it("says when somebody on the list has not started", () => {
    expect(describeHeadcount({ joined: 3, left: 1, startingLater: 1 })).toBe("3 joined this year, 1 left. 1 starts later.");
    expect(describeHeadcount({ joined: 0, left: 0, startingLater: 2 })).toBe("Nobody has joined or left this year. 2 start later.");
  });

  it("shortens a list of names", () => {
    expect(joinNames(["Ann"])).toBe("Ann");
    expect(joinNames(["Ann", "Ben"])).toBe("Ann and Ben");
    expect(joinNames(["Ann", "Ben", "Cy", "Di"])).toBe("Ann, Ben and 2 more");
  });
});

describe("payroll sentence", () => {
  const posted = [
    { label: "October 2026", gross: 100_000 },
    { label: "November 2026", gross: 103_100 },
  ];
  const run = { status: "POSTED", periodName: "November 2026", periodEnd: null, today: "2026-12-10", posted };

  it("says how long an open run has", () => {
    const open = { ...run, status: "DRAFT", periodName: "December 2026", periodEnd: "2026-12-31" };
    expect(describePayroll(open)).toBe("Draft. The period ends in 21 days.");
    expect(describePayroll({ ...open, status: "APPROVED", periodEnd: "2026-12-01" })).toBe("Approved, not yet posted.");
  });

  it("compares a posted run with the period before", () => {
    expect(describePayroll(run)).toBe("Posted. Gross TT$103.1K, up 3.1% on October 2026.");
    expect(describePayroll({ ...run, posted: posted.slice(1) })).toBe("Posted. Gross TT$103.1K.");
  });

  it("compares gross pay with the period before", () => {
    expect(grossSentence(posted[0]!, posted[1])).toBe("Gross TT$100.0K, down 3.0% on November 2026");
    expect(grossSentence(posted[0]!, posted[0])).toBe("Gross TT$100.0K, level with October 2026");
    expect(grossSentence(posted[0]!, undefined)).toBe("Gross TT$100.0K");
  });

  it("gives no figure that belongs to another period", () => {
    expect(describePayroll({ ...run, periodName: "Bonus 2026" })).toBe("Posted.");
    expect(describePayroll({ ...run, posted: [] })).toBe("Posted.");
  });
});

describe("coming up", () => {
  const base = {
    today: "2026-12-10",
    end: "2027-01-09",
    contracts: [],
    starters: [],
    tasks: [],
    payPeriod: null,
  };

  it("moves recurring holidays to their next date and sorts by date", () => {
    const items = buildComingUp({
      ...base,
      holidays: [
        { id: "h1", name: "Christmas Day", date: "2020-12-25", isRecurring: true },
        { id: "h2", name: "New Year's Day", date: "2020-01-01", isRecurring: true },
        { id: "h3", name: "One-off", date: "2026-11-01", isRecurring: false },
      ],
      starters: [{ id: "e1", name: "Jordan Ali", date: "2026-12-14" }],
      payPeriod: { id: "r1", name: "December 2026", date: "2026-12-31" },
    });
    expect(items.map((item) => [item.date, item.title])).toEqual([
      ["2026-12-14", "Jordan Ali starts"],
      ["2026-12-25", "Christmas Day"],
      ["2026-12-31", "December 2026 pay period ends"],
      ["2027-01-01", "New Year's Day"],
    ]);
    expect(items[0]!.href).toBe("/people/employees/e1");
  });

  it("leaves out contract ends outside the window", () => {
    const items = buildComingUp({
      ...base,
      holidays: [],
      contracts: [
        { id: "c1", employeeId: "e1", employeeName: "A B", endDate: "2026-12-15", positionTitle: "Officer" },
        { id: "c2", employeeId: "e2", employeeName: "C D", endDate: "2027-03-01", positionTitle: "Officer" },
      ],
    });
    expect(items.map((item) => item.id)).toEqual(["contract-c1"]);
  });

  it("includes a birthday and a last day inside the window", () => {
    const items = buildComingUp({
      ...base,
      holidays: [],
      leavers: [{ id: "e2", name: "C D", date: "2026-12-20" }],
      birthdays: [{ id: "e3", name: "E F", date: "2026-12-18" }],
    });
    expect(items.map((item) => item.title)).toEqual(["E F's birthday", "C D's last day"]);
  });
});

describe("quiet morning", () => {
  it("names the sooner of the next holiday and the next starter", () => {
    const items = buildComingUp({
      today: "2026-12-10",
      end: "2027-01-09",
      holidays: [{ id: "h1", name: "Christmas Day", date: "2020-12-25", isRecurring: true }],
      contracts: [],
      starters: [{ id: "e1", name: "Jordan Ali", date: "2026-12-14" }],
      tasks: [],
      payPeriod: null,
    });
    expect(quietMorningLine(items, "2026-12-10")).toBe("Jordan Ali starts in 4 days");
  });

  it("is empty when neither is in the list", () => {
    expect(quietMorningLine([], "2026-12-10")).toBeNull();
  });
});
