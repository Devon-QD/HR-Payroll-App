import { describe, expect, it } from "vitest";

import { countWeeksCoveredByRanges, weeksPerRange } from "@/src/modules/payroll/lib/contribution-weeks";
import { TT_HEALTH_SURCHARGE_2026 } from "@/src/modules/payroll/lib/health-surcharge";
import { checkNisBenefitAmount, nisBenefitLabel } from "@/src/modules/payroll/lib/nis-benefit";
import { nisClassEarnings } from "@/src/modules/payroll/lib/nis-contribution";
import { TT_NIS_2026_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import { checkPayRulesVersion, normalizePayRules } from "@/src/modules/payroll/lib/pay-rules";
import { assemblePayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";
import { shouldUseTaxYearPeriodPaye } from "@/src/modules/payroll/lib/tax-year-period-paye";
import { td4ItemName } from "@/src/modules/payroll/lib/td4-mapping";

describe("pay rules: tax and NIS", () => {
  it("defaults: unpaid leave before tax (owner's choice), the rest as before", () => {
    const checked = checkPayRulesVersion({ from: "2027-01-01" });
    expect(checked.ok && checked.version).toMatchObject({
      unpaidLeaveTax: "BEFORE_TAX",
      midYearPaye: "EMPLOYED_MONTHS",
      bonusTax: "AS_MONTHLY_PAY",
      nisEstimate: "WEEKLY_52",
      nisWeeks: "MONDAYS",
      nisClass: "PERIOD_PAY",
    });
  });
  it("a version saved before these choices reads the defaults", () => {
    const [version] = normalizePayRules([{ from: "2026-01-01", backPay: "FOR_MONTH" }]);
    expect(version?.unpaidLeaveTax).toBe("BEFORE_TAX");
    expect(version?.backPay).toBe("FOR_MONTH");
  });
  it("keeps chosen values and ignores unknown ones", () => {
    const checked = checkPayRulesVersion({ from: "2027-01-01", unpaidLeaveTax: "AFTER_TAX", midYearPaye: "FULL_YEAR", bonusTax: "COUNT_ONCE", nisEstimate: "WEEKS_EMPLOYED", nisWeeks: "ANY_DAY", nisClass: "nonsense" });
    expect(checked.ok && checked.version).toMatchObject({ unpaidLeaveTax: "AFTER_TAX", midYearPaye: "FULL_YEAR", bonusTax: "COUNT_ONCE", nisEstimate: "WEEKS_EMPLOYED", nisWeeks: "ANY_DAY", nisClass: "PERIOD_PAY" });
  });
});

describe("NIS weeks", () => {
  // March 2027: Mondays 1, 8, 15, 22, 29.
  const march = ["2027-03-01", "2027-03-31"] as const;
  it("Mondays: a start on Wednesday 3 March misses the first week", () => {
    expect(countWeeksCoveredByRanges(...march, [{ startDate: "2027-03-03", endDate: "2027-03-31" }], "MONDAYS")).toBe(4);
  });
  it("any day: the week of the Wednesday start counts", () => {
    expect(countWeeksCoveredByRanges(...march, [{ startDate: "2027-03-03", endDate: "2027-03-31" }], "ANY_DAY")).toBe(5);
  });
  it("any day: a week split between two contracts is counted once, for the first", () => {
    const ranges = [
      { startDate: "2027-03-01", endDate: "2027-03-10" },
      { startDate: "2027-03-11", endDate: "2027-03-31" },
    ];
    expect(weeksPerRange(...march, ranges, "ANY_DAY")).toEqual([2, 3]);
    expect(weeksPerRange(...march, ranges, "MONDAYS")).toEqual([2, 3]);
  });
  it("a leaver on Tuesday 16 March: Mondays counts the 15th's week either way", () => {
    expect(countWeeksCoveredByRanges(...march, [{ startDate: "2027-03-01", endDate: "2027-03-16" }], "MONDAYS")).toBe(3);
    expect(countWeeksCoveredByRanges(...march, [{ startDate: "2027-03-01", endDate: "2027-03-16" }], "ANY_DAY")).toBe(3);
  });
});

describe("NIS class pay", () => {
  it("period pay is unchanged", () => {
    expect(nisClassEarnings(3_000, 2)).toBe(3_000);
  });
  it("per week: 3,000 over 2 weeks is 1,500 a week, 6,500 a month", () => {
    expect(nisClassEarnings(3_000, 2, "WEEKLY_PAY")).toBe(6_500);
  });
  it("per week with no weeks falls back to the period's pay", () => {
    expect(nisClassEarnings(3_000, 0, "WEEKLY_PAY")).toBe(3_000);
  });
});

describe("PAYE for a mid-year hire", () => {
  it("counts only the months employed by default", () => {
    expect(shouldUseTaxYearPeriodPaye({ employmentStartDate: "2027-06-01", taxYear: 2027 })).toBe(true);
  });
  it("is like everyone else with FULL_YEAR", () => {
    expect(shouldUseTaxYearPeriodPaye({ employmentStartDate: "2027-06-01", taxYear: 2027, midYearPaye: "FULL_YEAR" })).toBe(false);
  });
});

describe("TD4 items", () => {
  it("unpaid leave lines are one item", () => {
    expect(td4ItemName("Unpaid leave — Unpaid leave")).toBe("Unpaid leave");
    expect(td4ItemName("Maternity leave at reduced pay")).toBe("Unpaid leave");
    expect(td4ItemName("Anything", "UNPAID_LEAVE")).toBe("Unpaid leave");
  });
  it("NIS benefit lines are one item", () => {
    expect(td4ItemName(nisBenefitLabel("Sick leave"))).toBe("NIS benefit taken off");
  });
});

describe("NIS benefit amount", () => {
  it("must be more than 0", () => {
    expect(checkNisBenefitAmount(0).ok).toBe(false);
    expect(checkNisBenefitAmount(null).ok).toBe(false);
  });
  it("rounds to the cent", () => {
    expect(checkNisBenefitAmount(812.345)).toEqual({ ok: true, amount: 812.35 });
  });
});

describe("payslip: unpaid leave before tax", () => {
  const base = {
    employee: { id: "emp-1", employeeNumber: "E-100", displayName: "Alex Example", dateOfBirth: "1990-01-15" },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER" as const,
    asOf: new Date("2026-07-16T12:00:00.000Z"),
    periodStart: new Date("2026-07-01T12:00:00.000Z"),
    periodEnd: new Date("2026-07-31T12:00:00.000Z"),
    bankAccounts: [{ bankName: "Republic Bank", accountNumber: "1234567890", amount: null, isPrimary: true }],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: TT_NIS_2026_CLASSES,
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: TT_HEALTH_SURCHARGE_2026,
  };
  const salary = { label: "Base salary", amount: 12_000, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" as const };
  const leave = { label: "Unpaid leave — Unpaid leave", amount: 2_000, detail: "5 days" };

  it("before tax: a minus earning lowers the pay PAYE is worked out on; take-home is higher", () => {
    const after = assemblePayslipPreview({ ...base, earnings: [salary], deductions: [{ ...leave, code: "UNPAID_LEAVE" as const }] });
    const before = assemblePayslipPreview({
      ...base,
      earnings: [salary, { ...leave, amount: -2_000, frequency: "Monthly", isTaxable: true, source: "VARIABLE_EARNING" as const, code: "UNPAID_LEAVE" as const }],
    });
    expect(after.monthlyTaxableEarnings).toBe(12_000);
    expect(before.monthlyTaxableEarnings).toBe(10_000);
    expect(before.grossPay).toBe(10_000);
    const paye = (slip: typeof before) => slip.deductions.find((line) => line.code === "PAYE")?.amount ?? 0;
    expect(paye(before)).toBeLessThan(paye(after));
    expect(before.netPay).toBeGreaterThan(after.netPay);
  });
});

describe("payslip: unpaid leave before tax, NIS by contract", () => {
  it("picks the NIS class from what is paid", () => {
    const input = {
      employee: { id: "emp-1", employeeNumber: "E-100", displayName: "Alex Example", dateOfBirth: "1990-01-15" },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "BANK_TRANSFER" as const,
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      periodStart: new Date("2026-07-01T12:00:00.000Z"),
      periodEnd: new Date("2026-07-31T12:00:00.000Z"),
      bankAccounts: [{ bankName: "Republic Bank", accountNumber: "1234567890", amount: null, isPrimary: true }],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
      contributionCoverageRanges: [{ startDate: "2026-07-01", endDate: "2026-07-31" }],
      nisCoverageSegments: [{ startDate: "2026-07-01", endDate: "2026-07-31", taxableEarnings: 6_000 }],
    };
    const salary = { label: "Base salary", amount: 6_000, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" as const };
    const full = assemblePayslipPreview({ ...input, earnings: [salary] });
    const lower = assemblePayslipPreview({
      ...input,
      earnings: [salary, { label: "Unpaid leave — Unpaid leave", amount: -4_000, frequency: "Monthly", isTaxable: true, source: "VARIABLE_EARNING" as const, code: "UNPAID_LEAVE" as const }],
    });
    const nis = (slip: typeof full) => slip.deductions.find((line) => line.code === "NIS_EMPLOYEE")?.amount ?? 0;
    expect(nis(lower)).toBeLessThan(nis(full));
  });
});
