import { describe, expect, it } from "vitest";

import { buildCalculatorPayslip, calculatePay, EMPTY_CALCULATOR_INPUT } from "./payroll-calculator";
import { RATES } from "./payroll-calculator.fixture";
import {
  calculateYear,
  splitRemainingTax,
  yearProblems,
  type YearInput,
  type YearPeriod,
} from "./payroll-year-calculator";

const YEAR_RATES = Array.from({ length: 12 }, () => RATES);
let nextId = 0;

const period = (values: Partial<YearPeriod>): YearPeriod => ({
  id: String((nextId += 1)),
  type: "EXPECTED",
  employer: "",
  start: "2027-07-01",
  end: "2027-12-31",
  entry: "MONTHLY",
  basicSalary: 0,
  taxableAllowances: 0,
  nonTaxableAllowances: 0,
  oneOffTaxable: 0,
  oneOffMonth: null,
  actualPaye: null,
  actualNis: null,
  actualHealth: null,
  estimatePaye: false,
  source: "CONFIRMED",
  ...values,
});
const before = (values: Partial<YearPeriod> = {}) =>
  period({
    type: "OTHER",
    start: "2027-01-01",
    end: "2027-06-30",
    basicSalary: 10_300,
    actualPaye: 3_542.1,
    ...values,
  });
const now = (values: Partial<YearPeriod> = {}) => period({ basicSalary: 18_000, ...values });

const input = (periods: YearPeriod[], values: Partial<YearInput> = {}): YearInput => ({
  year: 2027,
  periods,
  td1OnFile: true,
  pensionAnnual: 0,
  otherApprovedAnnual: 0,
  personalAllowance: null,
  taxCredits: 0,
  nonTaxableCountsForNis: false,
  age: null,
  receivingNisRetirementBenefit: false,
  ...values,
});
const run = (periods: YearPeriod[], values: Partial<YearInput> = {}) => {
  const full = input(periods, values);
  expect(yearProblems(full, YEAR_RATES)).toEqual([]);
  const result = calculateYear(full, YEAR_RATES);
  // Holds for every scenario in this file.
  const total = (pick: (row: (typeof result.rows)[number]) => number) =>
    Math.round(result.rows.reduce((sum, row) => sum + pick(row), 0) * 100) / 100;
  expect(total((row) => row.taxable)).toBe(result.annualTaxable);
  expect(total((row) => row.nisEmployee)).toBe(result.annualNis);
  if (result.payeDeducted != null && result.overpaid === 0 && result.remainingMonths > 0)
    expect(total((row) => row.reconciledPaye ?? 0)).toBe(result.annualTax);
  return result;
};

describe("joined from another employer in July", () => {
  it("matches the worked example to the cent", () => {
    const result = run([before(), now()]);
    expect(result).toMatchObject({
      otherEmployerTaxable: 61_800,
      expectedTaxable: 108_000,
      annualTaxable: 169_800,
      annualNis: 8_980.4,
      personalAllowance: 90_000,
      allowableNis: 6_286.28,
      totalDeductions: 96_286.28,
      chargeableIncome: 73_513.72,
      annualTax: 18_378.43,
      payeDeducted: 3_542.1,
      remainingTax: 14_836.33,
      overpaid: 0,
      remainingMonths: 6,
      reconciledPaye: 2_472.72,
      reconciledLastPaye: 2_472.73,
    });
    // 144.60 x 26 Mondays, then 200.80 x 26 Mondays.
    expect(result.rows[0]!.nisEmployee).toBe(3_759.6);
    expect(result.standardPaye).toBe(
      calculatePay({ ...EMPTY_CALCULATOR_INPUT, basicSalary: 18_000 }, RATES, "2027-07").paye,
    );
  });

  it("gives the same PAYE as live payroll once the earlier record is verified", () => {
    const live = buildCalculatorPayslip(
      { ...EMPTY_CALCULATOR_INPUT, basicSalary: 18_000 },
      RATES,
      "2027-07",
      0,
      {
        yearToDate: {
          employmentStartDate: "2027-07-01",
          priorTaxableYtd: 61_800,
          priorPayePaidYtd: 3_542.1,
          priorNisEmployeeYtd: 3_759.6,
          previousEmploymentStatus: "PREVIOUS_EMPLOYMENT",
          recognizePriorEmployment: true,
        },
      },
    );
    expect(live.paye?.monthlyPaye).toBe(run([before(), now()]).reconciledPaye);
  });

  it("shows what live payroll takes without that record", () => {
    // (108,000 - 90,000 - 70% of 5,220.80) x 25% / 6
    expect(run([before(), now()]).payrollWithoutRecord).toBe(597.73);
  });

  it("takes consolidated totals without counting them twice", () => {
    const totals = run([before({ entry: "TOTAL", basicSalary: 61_800 }), now()]);
    expect(totals.annualTax).toBe(18_378.43);
    expect(totals.rows).toHaveLength(7);
  });

  it("leaves the result open when earlier PAYE is not known", () => {
    const result = run([before({ actualPaye: null }), now()]);
    expect(result.annualTax).toBe(18_378.43);
    expect(result.payeDeducted).toBeNull();
    expect(result.remainingTax).toBeNull();
    expect(result.reconciledPaye).toBeNull();
    expect(result.rows[0]!.paye).toBeNull();
  });

  it("treats a typed zero as known", () => {
    expect(run([before({ actualPaye: 0 }), now()]).remainingTax).toBe(18_378.43);
  });

  it("estimates earlier PAYE only when asked, and says so", () => {
    const result = run([before({ actualPaye: null, estimatePaye: true }), now()]);
    expect(result.payeEstimated).toBe(true);
    expect(result.payeDeducted).toBeCloseTo(3_542.1, 0);
  });

  it("uses actual NIS instead of the calculated amount", () => {
    const result = run([before({ actualNis: 3_000 }), now()]);
    expect(result.annualNis).toBe(8_220.8);
    expect(result.nisEstimated).toBe(false);
  });

  it("reports overpaid tax without a negative deduction", () => {
    const result = run([before({ actualPaye: 25_000 }), now()]);
    expect(result.overpaid).toBe(6_621.57);
    expect(result.remainingTax).toBe(0);
    expect(result.reconciledPaye).toBe(0);
  });

  it("catches up tax that was under-deducted", () => {
    expect(run([before({ actualPaye: 1_000 }), now()]).reconciledPaye).toBe(2_896.41);
  });
});

describe("other timelines", () => {
  it("keeps the full allowance for someone with no earlier pay", () => {
    const result = run([now()]);
    expect(result.personalAllowance).toBe(90_000);
    expect(result.annualTaxable).toBe(108_000);
    expect(result.rows[0]).toMatchObject({ kind: "NO_PAY", end: "2027-06-30", gross: 0 });
    expect(result.reconciledPaye).toBe(597.73);
    expect(result.payrollWithoutRecord).toBeNull();
  });

  it("equals the standard calculation for a full year on one salary", () => {
    const result = run([now({ start: "2027-01-01" })]);
    expect(result.reconciledPaye).toBe(2_472.73);
    expect(result.standardPaye).toBe(2_472.73);
    expect(Math.abs(result.standardDifference!)).toBeLessThan(0.1);
  });

  it.each([
    ["promotion", 12_000, 18_000],
    ["reduction", 18_000, 12_000],
  ])("handles a midyear %s with NIS by class", (_, first, second) => {
    const result = run([
      period({ type: "PAID", start: "2027-01-01", end: "2027-06-30", basicSalary: first, actualPaye: 4_000 }),
      now({ basicSalary: second }),
    ]);
    expect(result.paidTaxable).toBe(first * 6);
    expect(result.annualTaxable).toBe(180_000);
    const [earlier, later] = result.rows;
    expect(earlier!.nisEmployee / 26).toBeCloseTo(first === 12_000 ? 177.6 : 200.8, 2);
    expect(later!.nisClass).not.toBe(earlier!.nisClass);
    expect(result.payrollWithoutRecord).toBeNull();
  });

  it("adds three employers and a gap", () => {
    const result = run([
      before({ end: "2027-02-28", actualPaye: 500 }),
      before({ start: "2027-03-01", end: "2027-04-30", actualPaye: 600 }),
      before({ start: "2027-05-01", end: "2027-05-31", actualPaye: 700 }),
      now(),
    ]);
    expect(result.payeDeducted).toBe(1_800);
    expect(result.otherEmployerTaxable).toBe(51_500);
    expect(result.rows.filter((row) => row.kind === "NO_PAY")).toHaveLength(1);
  });

  it("stops at the end of a six-month contract", () => {
    const result = run([now({ start: "2027-02-01", end: "2027-07-31" })]);
    expect(result.remainingMonths).toBe(6);
    expect(result.personalAllowance).toBe(90_000);
  });

  it("pro-rates a part month and counts only the Mondays worked", () => {
    const result = run([now({ start: "2027-07-16" })]);
    // 16 of 31 days; Mondays 19 and 26 July at class XII, 144.60.
    expect(result.rows[1]!.gross).toBe(9_290.32);
    expect(result.rows[1]!.nisEmployee).toBe(289.2);
  });

  it("uses one month for a pay change partway through it", () => {
    const result = run([
      now({ start: "2027-01-01", end: "2027-07-15", basicSalary: 10_300 }),
      now({ start: "2027-07-16" }),
    ]);
    expect(result.remainingMonths).toBe(12);
    expect(result.rows.filter((row) => row.start.startsWith("2027-07"))).toHaveLength(1);
  });

  it("counts a bonus once, in its month", () => {
    const result = run([now({ oneOffTaxable: 20_000, oneOffMonth: "2027-09" })]);
    expect(result.annualTaxable).toBe(128_000);
    expect(result.rows.find((row) => row.start === "2027-09-01")!.oneOffTaxable).toBe(20_000);
  });

  it("only counts this year for a contract that spans two", () => {
    expect(run([now({ start: "2027-07-01", end: "2028-06-30" })]).annualTaxable).toBe(108_000);
  });

  it("does not divide by zero when no pay is left", () => {
    const result = run([before()]);
    expect(result.remainingMonths).toBe(0);
    expect(result.reconciledPaye).toBeNull();
    expect(result.standardPaye).toBeNull();
  });

  it("taxes income above the first band at the higher rate", () => {
    const result = run([now({ start: "2027-01-01", basicSalary: 120_000 })]);
    const over = result.chargeableIncome - 1_000_000;
    expect(over).toBeGreaterThan(0);
    expect(result.annualTax).toBeCloseTo(250_000 + over * 0.3, 1);
  });

  it("allows two jobs at once, with a warning about BIR approval", () => {
    const result = run([before({ end: "2027-12-31" }), now()]);
    expect(result.personalAllowance).toBe(90_000);
    expect(result.warnings.join()).toContain("BIR approval");
  });

  it("warns when the same employer's periods overlap", () => {
    expect(run([now(), now()]).warnings.join()).toContain("counted twice");
  });
});

describe("TD1 and deductions", () => {
  it("applies approved deductions, a restricted allowance and credits", () => {
    const base = run([before(), now()]);
    expect(run([before(), now()], { otherApprovedAnnual: 10_000 }).annualTax).toBe(15_878.43);
    expect(run([before(), now()], { personalAllowance: 45_000 }).annualTax).toBe(29_628.43);
    expect(run([before(), now()], { personalAllowance: 0 }).personalAllowance).toBe(0);
    expect(run([before(), now()], { taxCredits: 2_500 }).annualTax).toBe(15_878.43);
    expect(run([before(), now()], { pensionAnnual: 80_000 }).otherDeductions).toBe(53_713.72);
    expect(base.otherDeductions).toBe(0);
  });

  it("changes standard PAYE, not the year's tax, when no TD1 is on file", () => {
    const result = run([before(), now()], { td1OnFile: false });
    expect(result.standardPaye).toBe(4_500);
    expect(result.annualTax).toBe(18_378.43);
  });
});

describe("rates during the year", () => {
  it("uses each month's own NIS rates", () => {
    const later = {
      ...RATES,
      nisClasses: RATES.nisClasses.map((row) => ({
        ...row,
        employeeWeeklyAmount: String(Number(row.employeeWeeklyAmount) * 2),
      })),
    };
    const rates = YEAR_RATES.map((bundle, index) => (index < 9 ? bundle : later));
    const result = calculateYear(input([now()]), rates);
    const month = (key: string) => result.rows.find((row) => row.key === key)!.nisEmployee;
    expect(month("2027-09")).toBe(803.2);
    expect(month("2027-10")).toBe(1_606.4);
  });

  it("reports missing rates and unusable dates", () => {
    const noPaye = { ...RATES, paye: null };
    expect(yearProblems(input([now()]), [noPaye, ...YEAR_RATES.slice(1)])[0]!.message).toContain("PAYE");
    const bad = [
      now({ start: "" }),
      now({ start: "2027-12-01", end: "2027-11-01" }),
      now({ start: "2026-01-01", end: "2026-12-31" }),
    ];
    expect(yearProblems(input(bad), YEAR_RATES)).toHaveLength(3);
  });
});

it("splits tax into months that add up exactly", () => {
  expect(splitRemainingTax(14_836.33, 6)).toEqual([2472.72, 2472.72, 2472.72, 2472.72, 2472.72, 2472.73]);
  expect(splitRemainingTax(0.05, 9).every((amount) => amount >= 0)).toBe(true);
  expect(splitRemainingTax(100, 0)).toEqual([]);
});
