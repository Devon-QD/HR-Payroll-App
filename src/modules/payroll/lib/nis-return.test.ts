import { describe, expect, it } from "vitest";

import { buildNi184Lines, buildNi187Summary, monthlyFilingDueDate, td4DueDate, type Ni184PayslipInput } from "@/src/modules/payroll/lib/nis-return";

function slip(overrides: Partial<Ni184PayslipInput>): Ni184PayslipInput {
  return {
    employeeId: "e1",
    employeeNumber: "1",
    nisNumber: "101234567",
    firstName: "Jane",
    lastName: "Doe",
    dateOfBirth: new Date("1990-05-01"),
    hireDate: new Date("2020-01-01"),
    terminationDate: null,
    grossPay: 10000,
    nis: { classCode: "XI", weeksInPeriod: 5, employeeWeekly: 90, employerWeekly: 180, employeeMonthly: 450, employerMonthly: 900 },
    employeePeriod: 450,
    employerPeriod: 900,
    ...overrides,
  };
}

describe("NI 184 lines", () => {
  it("gives the weekly and total contribution (employee + employer)", () => {
    const [line] = buildNi184Lines({ periodStart: "2026-11-01", periodEnd: "2026-11-30", slips: [slip({})] });
    expect(line.weeklyContribution).toBe(270);
    expect(line.totalContribution).toBe(1350);
    expect(line.dateOfBirth).toBeNull();
    expect(line.dateEmployed).toBeNull();
    expect(line.nisNumberValid).toBe(true);
  });

  it("shows date of birth and date employed only for new starters, last date only for leavers", () => {
    const lines = buildNi184Lines({
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      slips: [
        slip({ employeeId: "new", lastName: "Adams", hireDate: new Date("2026-11-09") }),
        slip({ employeeId: "left", lastName: "Brown", terminationDate: new Date("2026-11-20") }),
        slip({ employeeId: "none", lastName: "Clark", employeePeriod: 0, employerPeriod: 0 }),
      ],
    });
    expect(lines.map((line) => line.surname)).toEqual(["Adams", "Brown"]);
    expect(lines[0].dateOfBirth).toBe("1990-05-01");
    expect(lines[0].dateEmployed).toBe("2026-11-09");
    expect(lines[1].lastDateWorked).toBe("2026-11-20");
    const summary = buildNi187Summary({ lines, previousPeriodCount: 1, weeksInPeriod: 5 });
    expect(summary).toMatchObject({
      employeesAtEndOfPreviousPeriod: 1,
      employeesWhoLeft: 1,
      employeesWhoStarted: 1,
      employeesAtEndOfThisPeriod: 1,
      employeesBeingPaidFor: 2,
      totalContributionsPaid: 10,
      contributionsDue: 2700,
      headCountMismatch: true,
    });
  });

  it("adds a second payslip in the month to the same line", () => {
    const lines = buildNi184Lines({ periodStart: "2026-11-01", periodEnd: "2026-11-30", slips: [slip({}), slip({ grossPay: 500, employeePeriod: 10, employerPeriod: 20 })] });
    expect(lines).toHaveLength(1);
    expect(lines[0].totalContribution).toBe(1380);
    expect(lines[0].salaryForPeriod).toBe(10500);
  });

  it("takes a correction off the month, and drops a person whose NIS was all given back", () => {
    const month = { periodStart: "2026-11-01", periodEnd: "2026-11-30" };
    const correction = slip({ isCorrection: true, nis: null, grossPay: -2000, employeePeriod: -50, employerPeriod: -100 });
    for (const slips of [[slip({}), correction], [correction, slip({})]]) {
      expect(buildNi184Lines({ ...month, slips })[0]).toMatchObject({ salaryForPeriod: 8000, weeks: 5, employeeShare: 400, employerShare: 800, totalContribution: 1200, weeklyContribution: 240 });
    }
    // Pay changed inside the same NIS class.
    expect(buildNi184Lines({ ...month, slips: [slip({}), { ...correction, employeePeriod: 0, employerPeriod: 0 }] })[0]).toMatchObject({ salaryForPeriod: 8000, totalContribution: 1350 });
    expect(buildNi184Lines({ ...month, slips: [slip({}), { ...correction, employeePeriod: -450, employerPeriod: -900 }] })).toEqual([]);
  });
});

describe("filing dates", () => {
  it("monthly returns are due the 15th of the next month; TD4 by 28 February", () => {
    expect(monthlyFilingDueDate("2026-11")).toBe("2026-12-15");
    expect(monthlyFilingDueDate("2026-12")).toBe("2027-01-15");
    expect(td4DueDate(2026)).toBe("2027-02-28");
  });
});
