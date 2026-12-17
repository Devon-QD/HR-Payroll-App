import { describe, expect, it } from "vitest";

import { filingReminder, td4Reminder } from "@/src/core/dashboard/home-signals";
import { monthlyFilingDueDate, td4DueDate } from "@/src/modules/payroll/lib/nis-return";
import { payDateOutsideYearWarning } from "@/src/modules/payroll/lib/payment-readiness";
import {
  checkPayRulesVersion,
  gratuityReminderWindow,
  monthlyDueDate,
  PAY_RULES_DEFAULT,
  td4DueOn,
} from "@/src/modules/payroll/lib/pay-rules";
import {
  parsePayrollRetention,
  readRetentionYears,
  retainedUntil,
  retentionBlocksDelete,
} from "@/src/modules/payroll/lib/payroll-retention";
import { checkSheetDays } from "@/src/modules/payroll/lib/time-sheet-rules";

describe("filing due dates", () => {
  it("default to the 15th of the next month and 28 February", () => {
    expect(monthlyFilingDueDate("2026-12")).toBe("2027-01-15");
    expect(td4DueDate(2026)).toBe("2027-02-28");
  });

  it("follow the chosen day, kept inside the month", () => {
    expect(monthlyDueDate("2027-01", 20)).toBe("2027-02-20");
    expect(monthlyDueDate("2027-01", 31)).toBe("2027-02-28");
    expect(td4DueOn(2026, "02-29")).toBe("2027-02-28");
    expect(td4DueOn(2027, "02-29")).toBe("2028-02-29");
    expect(td4DueOn(2026, "03-31")).toBe("2027-03-31");
  });

  it("Home reminders use the same dates", () => {
    expect(filingReminder("2027-01-10")?.due).toBe("2027-01-15");
    expect(filingReminder("2027-01-10", 20)?.due).toBe("2027-01-20");
    expect(td4Reminder("2027-02-20")?.due).toBe("2027-02-28");
    expect(td4Reminder("2027-03-10", "03-15")?.due).toBe("2027-03-15");
  });
});

describe("pay rules: filing and checks", () => {
  const base = { ...PAY_RULES_DEFAULT[0]!, from: "2027-01-01" };

  it("old saved versions read the defaults", () => {
    const { filingDueDay: _a, td4Due: _b, longDayHours: _c, gratuityReminderDays: _d, ...old } = base;
    const checked = checkPayRulesVersion(old);
    expect(checked.ok && checked.version).toMatchObject({ filingDueDay: 15, td4Due: "02-28", longDayHours: 16, gratuityReminderDays: [30, 60, 90] });
  });

  it("reads typed values and refuses bad ones", () => {
    const checked = checkPayRulesVersion({ ...base, filingDueDay: "20", td4Due: "03-31", longDayHours: "14", gratuityReminderDays: "90, 14, 45" });
    expect(checked.ok && checked.version).toMatchObject({ filingDueDay: 20, td4Due: "03-31", longDayHours: 14, gratuityReminderDays: [14, 45, 90] });
    expect(checkPayRulesVersion({ ...base, filingDueDay: "32" }).ok).toBe(false);
    expect(checkPayRulesVersion({ ...base, td4Due: "02-30" }).ok).toBe(false);
    expect(checkPayRulesVersion({ ...base, longDayHours: "25" }).ok).toBe(false);
    expect(checkPayRulesVersion({ ...base, gratuityReminderDays: "0, 30" }).ok).toBe(false);
  });

  it("gratuity reminders take the smallest window that fits", () => {
    expect(gratuityReminderWindow(-1, [30, 60, 90])).toEqual({ label: "overdue", nearest: true });
    expect(gratuityReminderWindow(20, [30, 60, 90])).toEqual({ label: "30-day", nearest: true });
    expect(gratuityReminderWindow(75, [30, 60, 90])).toEqual({ label: "90-day", nearest: false });
    expect(gratuityReminderWindow(91, [30, 60, 90])).toBeNull();
    expect(gratuityReminderWindow(100, [14, 120])).toEqual({ label: "120-day", nearest: false });
  });

  it("a long day follows the chosen hours", () => {
    const contracts = [
      { id: "c1", status: "ACTIVE", payBasis: "HOURLY", startDate: "2026-01-01", lastDay: null, baseSalary: 50, salarySteps: [], standardHoursPerDay: 8 },
    ] as never;
    const days = [{ date: "2027-01-04", hours: 15 }];
    expect(checkSheetDays({ periodKey: "2027-01", days, contracts })).toBeNull();
    expect(checkSheetDays({ periodKey: "2027-01", days, contracts, longDayHours: 14 })).toMatch(/confirm long days/);
  });
});

describe("December pay date", () => {
  it("warns only when the pay date is in another year", () => {
    expect(payDateOutsideYearWarning("2026-12-31", "2026-12-31")).toBeNull();
    expect(payDateOutsideYearWarning(null, "2026-12-31")).toBeNull();
    expect(payDateOutsideYearWarning("2027-01-05", "2026-12-31")).toMatch(/counts in the 2026 tax year/);
  });
});

describe("payroll record retention", () => {
  it("is off unless a number of years is saved", () => {
    expect(parsePayrollRetention(null)).toEqual({ years: null });
    expect(parsePayrollRetention({ years: 6 })).toEqual({ years: 6 });
    expect(parsePayrollRetention({ years: 0 })).toEqual({ years: null });
    expect(readRetentionYears("")).toEqual({ ok: true, years: null });
    expect(readRetentionYears("6")).toEqual({ ok: true, years: 6 });
    expect(readRetentionYears("2.5").ok).toBe(false);
  });

  it("keeps a posted run until the years have passed after its month", () => {
    expect(retainedUntil("2026-12-31", 6)).toBe("2033-01-01");
    expect(retentionBlocksDelete("2026-12-31", 6, "2032-12-31")).toBe("2033-01-01");
    expect(retentionBlocksDelete("2026-12-31", 6, "2033-01-01")).toBeNull();
    expect(retentionBlocksDelete("2026-12-31", null, "2027-01-01")).toBeNull();
  });
});
