import { describe, expect, it } from "vitest";

import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";

import { TT_HEALTH_SURCHARGE_2026 } from "./health-surcharge";
import { TT_NIS_CLASS_Z_2027_RATES } from "./nis-class-z-seed-data";
import { TT_NIS_2027_CLASSES } from "./nis-seed-data";
import {
  calculatePay,
  EMPTY_CALCULATOR_INPUT,
  missingCalculatorRates,
  parseCalculatorAmount,
  solveNetToGross,
  type CalculatorInput,
} from "./payroll-calculator";
import { TT_PAYE_2026_CONFIG } from "./statutory-test-values.fixture";

const schedule = {
  effectiveFrom: "2027-01-04",
  effectiveTo: null,
  versionLabel: "2027",
  isActive: true,
  isCurrent: true,
  notes: null,
};

const RATES = {
  asOf: "2027-01-31",
  taxYear: 2027,
  paye: {
    ...schedule,
    id: "paye",
    countryCode: "TT",
    taxYear: 2027,
    currencyCode: "TTD",
    personalAllowanceAnnual: String(TT_PAYE_2026_CONFIG.personalAllowanceAnnual),
    nisDeductiblePortion: String(TT_PAYE_2026_CONFIG.nisDeductiblePortion),
    approvedDeductionCapAnnual: String(TT_PAYE_2026_CONFIG.approvedDeductionCapAnnual),
    sourceReference: null,
    approvedByUserId: null,
    approvedAt: null,
    brackets: TT_PAYE_2026_CONFIG.brackets.map((bracket, index) => ({
      id: String(index),
      upToAmount: bracket.upToAmount == null ? null : String(bracket.upToAmount),
      ratePercent: String(bracket.ratePercent),
      sortOrder: index,
    })),
  },
  nisClasses: TT_NIS_2027_CLASSES.map((row) => ({
    ...schedule,
    id: row.classCode,
    classCode: row.classCode,
    monthlyMin: String(row.monthlyMin),
    monthlyMax: row.monthlyMax == null ? null : String(row.monthlyMax),
    employeeWeeklyAmount: String(row.employeeWeeklyAmount),
    employerWeeklyAmount: String(row.employerWeeklyAmount),
  })),
  classZRates: TT_NIS_CLASS_Z_2027_RATES.map((row, index) => ({
    ...schedule,
    id: String(index),
    monthlyMin: String(row.monthlyMin),
    monthlyMax: row.monthlyMax == null ? null : String(row.monthlyMax),
    employerWeeklyAmount: String(row.employerWeeklyAmount),
  })),
  nisEligibility: { fullRetirementAge: 65, earlyRetirementAge: 60 },
  health: {
    ...schedule,
    ...TT_HEALTH_SURCHARGE_2026,
    id: "health",
    higherWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.higherWeeklyAmount),
    lowerWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.lowerWeeklyAmount),
    weeklyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.weeklyEarningsThreshold),
    monthlyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.monthlyEarningsThreshold),
  },
} as unknown as StatutoryConfigBundle;

const pay = (input: Partial<CalculatorInput>, month = "2027-01") =>
  calculatePay({ ...EMPTY_CALCULATOR_INPUT, ...input }, RATES, month);

describe("gross to net", () => {
  it.each([
    [16_000, 1_972.73, 13_191.07],
    [18_000, 2_472.73, 14_691.07],
    [33_000, 6_222.73, 25_941.07],
  ])("salary %d, January 2027", (basicSalary, paye, net) => {
    const result = pay({ basicSalary });
    expect(result.paye).toBe(paye);
    expect(result.nisEmployee).toBe(803.2);
    expect(result.healthSurcharge).toBe(33);
    expect(result.netPay).toBe(net);
    expect(result.payslip.paye?.td1?.annualDeductionsApplied).toBe(97_309.12);
  });

  it("without a TD1 gives no personal allowance and no NIS relief, as live payroll does", () => {
    expect(pay({ basicSalary: 33_000, td1OnFile: false }).paye).toBe(8_250);
  });

  it("takes an approved extra TD1 deduction off chargeable income", () => {
    const result = pay({ basicSalary: 18_000, otherApprovedAnnual: 30_000 });
    expect(result.paye).toBe(1_847.73);
    expect(result.netPay).toBe(15_316.07);
  });

  it("keeps pension inside the combined cap", () => {
    const result = pay({ basicSalary: 33_000, pensionAnnual: 100_000 });
    expect(result.payslip.paye?.td1?.annualDeductionsApplied).toBe(150_000);
  });

  it("gives the same PAYE in every month; only the contribution weeks differ", () => {
    for (const month of ["2027-02", "2027-03", "2027-07", "2027-12"]) {
      expect(pay({ basicSalary: 18_000 }, month).paye, month).toBe(2_472.73);
    }
    expect(pay({ basicSalary: 18_000 }, "2027-03").nisEmployee).toBe(1_004);
  });

  it("keeps non-taxable allowances out of PAYE, and out of NIS unless told otherwise", () => {
    const base = pay({ basicSalary: 5_000 });
    const out = pay({ basicSalary: 5_000, nonTaxableAllowances: 1_500 });
    expect(out.paye).toBe(base.paye);
    expect(out.nisEmployee).toBe(base.nisEmployee);
    expect(out.netPay).toBe(base.netPay + 1_500);
    const counted = pay({
      basicSalary: 5_000,
      nonTaxableAllowances: 1_500,
      nonTaxableCountsForNis: true,
    });
    expect(counted.nisEmployee).toBeGreaterThan(base.nisEmployee);
    expect(counted.payslip.monthlyTaxableEarnings).toBe(5_000);
  });

  it("handles zero pay, pay below the allowance, and ages 60 and 65", () => {
    expect(pay({}).netPay).toBe(0);
    expect(pay({ basicSalary: 5_000 }).paye).toBe(0);
    expect(pay({ basicSalary: 18_000, age: 60 }).healthSurcharge).toBe(0);
    const classZ = pay({ basicSalary: 18_000, age: 65 });
    expect(classZ.nisEmployee).toBe(0);
    expect(classZ.employerMonth.employerNis).toBeGreaterThan(0);
  });
});

describe("employer cost", () => {
  it("adds employer NIS and benefits, not employee deductions, and keeps gratuity apart", () => {
    const { employerMonth, employerYear } = pay({
      basicSalary: 18_000,
      otherDeductions: 500,
      employerBenefits: 1_000,
      gratuityPercent: 20,
    });
    expect(employerMonth).toEqual({
      gross: 18_000,
      employerNis: 1_606.4,
      benefits: 1_000,
      cash: 20_606.4,
      gratuity: 3_600,
      total: 24_206.4,
    });
    // 52 Mondays in 2027 at 401.60.
    expect(employerYear.employerNis).toBe(20_883.2);
    expect(employerYear.total).toBe(216_000 + 20_883.2 + 12_000 + 43_200);
  });
});

describe("net to gross", () => {
  const options = { ...EMPTY_CALCULATOR_INPUT };

  it.each([1_000, 4_321.09, 8_000, 13_191.07, 14_691.07, 25_941.07, 100_000])(
    "reaches %d exactly, and no lower salary does",
    (target) => {
      const solved = solveNetToGross(options, target, RATES, "2027-01")!;
      expect(solved.result.netPay).toBe(target);
      expect(solved.difference).toBe(0);
      const found = solved.result.basicSalary;
      for (let salary = Math.max(0, found - 400); salary < found; salary += 0.37) {
        const basicSalary = Math.round(salary * 100) / 100;
        // A few cents below can round to the same net pay.
        if (basicSalary < found - 0.05) {
          expect(pay({ basicSalary }).netPay, String(basicSalary)).toBeLessThan(target);
        }
      }
    },
  );

  it("prefers the whole-dollar salary when cents give the same net pay", () => {
    const solved = solveNetToGross(options, 14_691.07, RATES, "2027-01")!;
    expect(solved.result.basicSalary).toBe(18_000);
  });

  it("finds the lower salary, and names the higher one, where the NIS class changes", () => {
    const target = pay({ basicSalary: 13_610 }).netPay;
    const solved = solveNetToGross(options, target, RATES, "2027-01")!;
    expect(solved.result.basicSalary).toBeLessThan(13_600);
    expect(solved.otherSalaries).toHaveLength(1);
    const [other] = solved.otherSalaries;
    expect(Math.abs(other! - 13_610)).toBeLessThan(0.05);
    expect(pay({ basicSalary: other! }).netPay).toBe(target);
  });

  it("works with allowances, deductions and no TD1", () => {
    const input = {
      ...options,
      taxableAllowances: 2_000,
      nonTaxableAllowances: 1_500,
      nonTaxableCountsForNis: true,
      otherDeductions: 250,
      td1OnFile: false,
    };
    const solved = solveNetToGross(input, 15_000, RATES, "2027-03")!;
    expect(solved.result.netPay).toBe(15_000);
  });

  it("reports the excess when allowances alone pass the target", () => {
    const solved = solveNetToGross(
      { ...options, nonTaxableAllowances: 3_000 },
      2_000,
      RATES,
      "2027-01",
    )!;
    expect(solved.result.basicSalary).toBe(0);
    expect(solved.difference).toBe(1_000);
  });

  it("returns null when the target is out of range", () => {
    expect(solveNetToGross(options, 9_999_999, RATES, "2027-01")).toBeNull();
  });
});

describe("inputs and rates", () => {
  it("parses typed amounts and refuses the rest", () => {
    expect(parseCalculatorAmount("18,000.50")).toBe(18_000.5);
    expect(parseCalculatorAmount("$500")).toBe(500);
    expect(parseCalculatorAmount(" ")).toBe(0);
    for (const bad of ["-5", "abc", "1.234", "1e9", "99999999999", "."]) {
      expect(parseCalculatorAmount(bad), bad).toBeNull();
    }
  });

  it("refuses to calculate when a schedule is missing", () => {
    const noPaye = { ...RATES, paye: null };
    expect(missingCalculatorRates(noPaye)).toEqual(["PAYE"]);
    expect(() => calculatePay(EMPTY_CALCULATOR_INPUT, noPaye, "2027-01")).toThrow(/PAYE/);
  });
});
