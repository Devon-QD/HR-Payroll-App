import { describe, expect, it } from "vitest";

import { checkSheetDays, contractOn, monthDays, sheetSegments, type SheetContract } from "@/src/modules/payroll/lib/time-sheet-rules";

const hourly: SheetContract = {
  id: "c1",
  status: "ACTIVE",
  payBasis: "HOURLY",
  startDate: "2026-12-05",
  lastDay: null,
  baseSalary: 20.5,
  salarySteps: [],
  standardHoursPerDay: null,
  overtimePaid: true,
  jobTitle: "Driver",
};

describe("time sheet rules", () => {
  it("lists every day of the month", () => {
    expect(monthDays("2027-02")).toHaveLength(28);
    expect(monthDays("2026-12").at(-1)).toBe("2026-12-31");
  });

  it("only takes hours on days a daily or hourly contract covers", () => {
    expect(contractOn([hourly], "2026-12-04")).toBeNull();
    expect(contractOn([{ ...hourly, payBasis: "SALARIED" }], "2026-12-10")).toBeNull();
    expect(checkSheetDays({ periodKey: "2026-12", days: [{ date: "2026-12-04", hours: 8 }], contracts: [hourly] })).toMatch(/no daily or hourly contract/);
    expect(checkSheetDays({ periodKey: "2026-12", days: [{ date: "2026-12-04", hours: 0 }], contracts: [hourly] })).toBeNull();
  });

  it("checks the hours typed", () => {
    const check = (hours: number, confirmLong = false) =>
      checkSheetDays({ periodKey: "2026-12", days: [{ date: "2026-12-07", hours }], contracts: [hourly], confirmLong });
    expect(check(7.5)).toBeNull();
    expect(check(7.3)).toMatch(/quarter hours/);
    expect(check(25)).toMatch(/between 0 and 24/);
    expect(check(-1)).toMatch(/between 0 and 24/);
    expect(check(17)).toMatch(/confirm long days/);
    expect(check(17, true)).toBeNull();
    expect(checkSheetDays({ periodKey: "2026-12", days: [{ date: "2027-01-01", hours: 1 }], contracts: [hourly] })).toMatch(/not in this month/);
    expect(
      checkSheetDays({ periodKey: "2026-12", days: [{ date: "2026-12-07", hours: 1 }, { date: "2026-12-07", hours: 2 }], contracts: [hourly] }),
    ).toMatch(/entered twice/);
  });

  it("splits the month where the rate changes", () => {
    const stepped = { ...hourly, salarySteps: [{ from: "2026-12-05", baseSalary: 20.5 }, { from: "2026-12-20", baseSalary: 22 }] };
    expect(sheetSegments([stepped], "2026-12").map((segment) => [segment.startDate, segment.endDate, segment.rate, segment.hoursPerDay])).toEqual([
      ["2026-12-05", "2026-12-19", 20.5, 8],
      ["2026-12-20", "2026-12-31", 22, 8],
    ]);
  });
});
