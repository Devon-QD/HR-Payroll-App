/**
 * Payroll Calculator (client-safe, pure).
 *
 * Every figure comes from `assemblePayslipPreview`, the function live payslips
 * use, with the statutory rates in effect for the chosen month. Nothing here
 * holds a rate, reads the database or writes anything.
 *
 * Assumes a standard full-year employee on the same pay all year. Mid-year
 * joiners, previous-employer pay and part months are in payroll-year-calculator.
 */
import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import {
  countMondaysInRange,
  countMondaysInTaxYear,
} from "@/src/modules/payroll/lib/contribution-weeks";
import { toHealthConfigInput } from "@/src/modules/payroll/lib/health-surcharge";
import { fromCents, roundToCents, sumMoney, toCents } from "@/src/modules/payroll/lib/money";
import { toNisClassZRateInputs } from "@/src/modules/payroll/lib/nis-class-z";
import { toNisClassInputs } from "@/src/modules/payroll/lib/nis-contribution";
import { toPayeConfigInput } from "@/src/modules/payroll/lib/paye-contribution";
import {
  assemblePayslipPreview,
  type AssemblePayslipPreviewInput,
  type PayslipEarningInput,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import type { Td1ClaimInput } from "@/src/modules/payroll/lib/td1-resolution";

/** Highest monthly amount accepted in any field. */
export const CALCULATOR_MAX_AMOUNT = 10_000_000;

export type CalculatorInput = {
  basicSalary: number;
  taxableAllowances: number;
  nonTaxableAllowances: number;
  /** Non-taxable allowances still count for NIS and Health Surcharge. */
  nonTaxableCountsForNis: boolean;
  /** Voluntary deductions taken from this month's pay. */
  otherDeductions: number;
  td1OnFile: boolean;
  /** Annual pension contributions claimed on the TD1 (inside the combined cap). */
  pensionAnnual: number;
  /** Other annual TD1 deductions BIR has approved (outside the combined cap). */
  otherApprovedAnnual: number;
  /** Null: normal NIS and Health Surcharge rules, no age exemption. */
  age: number | null;
  receivingNisRetirementBenefit: boolean;
  /** Monthly employer-paid pension, insurance and other benefits. */
  employerBenefits: number;
  /** Gratuity set aside, as a percentage of basic salary. */
  gratuityPercent: number;
};

export const EMPTY_CALCULATOR_INPUT: CalculatorInput = {
  basicSalary: 0,
  taxableAllowances: 0,
  nonTaxableAllowances: 0,
  nonTaxableCountsForNis: false,
  otherDeductions: 0,
  td1OnFile: true,
  pensionAnnual: 0,
  otherApprovedAnnual: 0,
  age: null,
  receivingNisRetirementBenefit: false,
  employerBenefits: 0,
  gratuityPercent: 0,
};

export type CalculatorEmployerCost = {
  gross: number;
  employerNis: number;
  benefits: number;
  /** Paid out by the employer in the period: gross, NIS and benefits. */
  cash: number;
  /** Set aside for later, not paid in the period. */
  gratuity: number;
  total: number;
};

export type CalculatorResult = {
  payslip: PayslipPreview;
  basicSalary: number;
  grossPay: number;
  paye: number;
  nisEmployee: number;
  healthSurcharge: number;
  otherDeductions: number;
  totalDeductions: number;
  netPay: number;
  /** Annual PAYE as a share of annual taxable pay, 0–1. */
  effectiveTaxRate: number;
  /** Net pay as a share of gross pay, 0–1. */
  takeHomeShare: number;
  employerMonth: CalculatorEmployerCost;
  employerYear: CalculatorEmployerCost;
  weeksInYear: number;
  warnings: string[];
};

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isCalculatorMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH_KEY.test(value);
}

/** First and last day of a `YYYY-MM` month, as UTC dates. */
export function calculatorMonthBounds(month: string): { start: Date; end: Date } {
  const match = MONTH_KEY.exec(month);
  if (!match) throw new Error(`Invalid calculator month: ${month}`);
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  return {
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    end: new Date(Date.UTC(year, monthNumber, 0)),
  };
}

/** Schedules with no rates for the month. Never calculate past a missing one. */
export function missingCalculatorRates(rates: StatutoryConfigBundle): string[] {
  const missing: string[] = [];
  if (!rates.paye || rates.paye.brackets.length === 0) missing.push("PAYE");
  if (rates.nisClasses.length === 0) missing.push("NIS");
  if (!rates.health) missing.push("Health Surcharge");
  return missing;
}

export type CalculatorTd1 = Pick<
  CalculatorInput,
  "td1OnFile" | "pensionAnnual" | "otherApprovedAnnual"
> & {
  /** Restricted annual allowance. Missing or null: the full statutory amount. */
  personalAllowance?: number | null;
  /** BIR-approved credits: they reduce tax, not income. */
  taxCredits?: number;
};

export function calculatorTd1Claim(input: CalculatorTd1): Td1ClaimInput {
  if (!input.td1OnFile) {
    // Same claim live payroll builds for an employee with no TD1.
    return {
      mode: "STATUTORY_DEFAULT",
      status: "NOT_SUBMITTED",
      personalAllowanceEligible: false,
    };
  }
  const credits = input.taxCredits ?? 0;
  const allowance = input.personalAllowance ?? null;
  const approved = input.otherApprovedAnnual > 0 || credits > 0 || allowance != null;
  return {
    mode: approved ? "CUSTOM_TD1" : "STANDARD_TD1",
    status: approved ? "APPROVED" : "SUBMITTED",
    personalAllowanceEligible: true,
    personalAllowanceClaimed: true,
    nisClaimed: true,
    groupPensionAnnual: input.pensionAnnual,
    otherSeparateAnnual: input.otherApprovedAnnual,
    customPersonalAllowance: allowance,
    taxCreditsAnnual: credits,
  };
}

function earningsFor(input: CalculatorInput, asOf: string): PayslipEarningInput[] {
  const earnings: PayslipEarningInput[] = [
    {
      label: "Basic salary",
      amount: input.basicSalary,
      frequency: "MONTHLY",
      isTaxable: true,
      source: "CONTRACT_SALARY",
    },
  ];
  if (input.taxableAllowances > 0) {
    earnings.push({
      label: "Taxable allowances",
      amount: input.taxableAllowances,
      frequency: "MONTHLY",
      isTaxable: true,
      source: "CONTRACT_ALLOWANCE",
    });
  }
  if (input.nonTaxableAllowances > 0) {
    earnings.push({
      label: "Non-taxable allowances",
      amount: input.nonTaxableAllowances,
      frequency: "MONTHLY",
      isTaxable: false,
      source: "CONTRACT_ALLOWANCE",
      treatment: {
        classification: "NON_TAXABLE",
        payeApplicable: false,
        nisApplicable: input.nonTaxableCountsForNis,
        healthApplicable: input.nonTaxableCountsForNis,
        earningKind: "EMOLUMENT",
        approvedExemptLimit: null,
        // The page states that approval is assumed, so no missing-reference warning.
        approvalReference: "Assumed",
        approvalEffectiveOn: null,
        approvalExpiresOn: null,
        exemptionRequiresApproval: false,
        subjectToTravellingDispensationCeiling: false,
        asOf,
        td4Category: "OTHER_ALLOWANCE",
      },
    });
  }
  return earnings;
}

/** Days employed in the month, with the NIS-assessable pay for those days. */
export type CalculatorCoverage = Array<{
  startDate: string;
  endDate: string;
  taxableEarnings: number;
}>;

type PayslipOptions = {
  /** Omitted: employed for the whole month. */
  coverage?: CalculatorCoverage;
  td1?: CalculatorTd1;
  /** Replaces the full-year basis with payroll's own year-to-date figures. */
  yearToDate?: Partial<NonNullable<AssemblePayslipPreviewInput["cumulativePaye"]>>;
};

export function buildCalculatorPayslip(
  input: CalculatorInput,
  rates: StatutoryConfigBundle,
  month: string,
  nisPaidBefore: number,
  options: PayslipOptions = {},
): PayslipPreview {
  const { start, end } = calculatorMonthBounds(month);
  const taxYear = end.getUTCFullYear();
  return assemblePayslipPreview({
    employee: {
      id: "calculator",
      employeeNumber: "",
      displayName: "Calculation",
      dateOfBirth: input.age == null ? null : `${taxYear - input.age}-01-01`,
    },
    currency: rates.paye?.currencyCode ?? "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "CASH",
    asOf: end,
    periodStart: start,
    periodEnd: end,
    earnings: earningsFor(input, end.toISOString().slice(0, 10)),
    deductions:
      input.otherDeductions > 0
        ? [{ label: "Other deductions", amount: input.otherDeductions }]
        : [],
    bankAccounts: [],
    readiness: { isReady: true, blockingIssues: [], softWarnings: [] },
    td1Claim: calculatorTd1Claim(options.td1 ?? input),
    contributionCoverageRanges: options.coverage,
    nisCoverageSegments: options.coverage,
    receivingNisRetirementBenefit: input.receivingNisRetirementBenefit,
    nisClasses: toNisClassInputs(rates.nisClasses),
    classZRates: toNisClassZRateInputs(rates.classZRates),
    nisEligibilityConfig: rates.nisEligibility,
    payeConfig: rates.paye ? toPayeConfigInput(rates.paye) : null,
    healthConfig: rates.health ? toHealthConfigInput(rates.health) : null,
    // Not cumulative and no hire date, so PAYE stays annual tax ÷ 12. Only the
    // NIS already paid this year is used, to project the annual NIS relief.
    cumulativePaye: {
      enabled: false,
      taxYear,
      employmentStartDate: null,
      currentEmployerTaxableYtd: 0,
      currentEmployerPayePaidYtd: 0,
      currentEmployerNisPaidYtd: nisPaidBefore,
      priorTaxableYtd: 0,
      priorPayePaidYtd: 0,
      priorNisEmployeeYtd: 0,
      priorOtherApprovedYtd: 0,
      monthsElapsed: end.getUTCMonth() + 1,
      ...options.yearToDate,
    },
  });
}

/** Payslip for the month, with the same NIS assumed for earlier months. */
export function calculatorPayslip(
  input: CalculatorInput,
  rates: StatutoryConfigBundle,
  month: string,
  options: PayslipOptions = {},
): PayslipPreview {
  const { start, end } = calculatorMonthBounds(month);
  const first = buildCalculatorPayslip(input, rates, month, 0, options);
  const weeksBefore = countMondaysInRange(
    new Date(Date.UTC(end.getUTCFullYear(), 0, 1)),
    new Date(start.getTime() - 86_400_000),
  );
  const weekly = first.nis?.employeeWeekly ?? 0;
  if (weeksBefore === 0 || weekly === 0) return first;
  return buildCalculatorPayslip(
    input,
    rates,
    month,
    roundToCents(weekly * weeksBefore),
    options,
  );
}

function employerCost(
  gross: number,
  employerNis: number,
  benefits: number,
  gratuity: number,
): CalculatorEmployerCost {
  const cash = sumMoney(gross, employerNis, benefits);
  return { gross, employerNis, benefits, cash, gratuity, total: sumMoney(cash, gratuity) };
}

export function calculatePay(
  input: CalculatorInput,
  rates: StatutoryConfigBundle,
  month: string,
): CalculatorResult {
  const missing = missingCalculatorRates(rates);
  if (missing.length > 0) {
    throw new Error(`No ${missing.join(", ")} rates for ${month}.`);
  }
  const payslip = calculatorPayslip(input, rates, month);
  const amountOf = (label: string) =>
    payslip.deductions.find((line) => line.label === label)?.amount ?? 0;

  const weeksInYear = countMondaysInTaxYear(
    calculatorMonthBounds(month).end.getUTCFullYear(),
  );
  const nis = payslip.nis;
  const employerWeekly =
    nis?.category === "CLASS_Z"
      ? nis.classZEmployerWeekly
      : (nis?.employerWeekly ?? 0);
  const employerNis = sumMoney(
    ...payslip.employerContributions.map((line) => line.amount),
  );
  const gratuityRate = input.gratuityPercent / 100;
  const annualTaxable = payslip.paye?.annualTaxableIncome ?? 0;

  const warnings = payslip.warnings.filter(
    (warning) => !warning.startsWith("Employee date of birth is not set"),
  );
  if (payslip.netPay < 0) {
    warnings.push("Deductions are more than gross pay.");
  }

  return {
    payslip,
    basicSalary: payslip.baseSalary,
    grossPay: payslip.grossPay,
    paye: amountOf("PAYE (income tax)"),
    nisEmployee: amountOf("NIS (employee)"),
    healthSurcharge: amountOf("Health Surcharge"),
    otherDeductions: amountOf("Other deductions"),
    totalDeductions: payslip.totalDeductions,
    netPay: payslip.netPay,
    effectiveTaxRate:
      annualTaxable > 0 ? (payslip.paye?.annualTax ?? 0) / annualTaxable : 0,
    takeHomeShare: payslip.grossPay > 0 ? payslip.netPay / payslip.grossPay : 0,
    employerMonth: employerCost(
      payslip.grossPay,
      employerNis,
      input.employerBenefits,
      roundToCents(input.basicSalary * gratuityRate),
    ),
    employerYear: employerCost(
      roundToCents(payslip.grossPay * 12),
      roundToCents(employerWeekly * weeksInYear),
      roundToCents(input.employerBenefits * 12),
      roundToCents(input.basicSalary * 12 * gratuityRate),
    ),
    weeksInYear,
    warnings,
  };
}

export type NetToGrossResult = {
  /** Lowest basic salary whose net pay reaches the target (whole dollars when cents tie). */
  result: CalculatorResult;
  /** Net pay minus target. Zero unless allowances alone exceed the target. */
  difference: number;
  /** Higher basic salaries that give the same net pay. */
  otherSalaries: number[];
};

/**
 * Find the basic salary for a target net pay.
 *
 * Net pay rises with salary except where the NIS class or the Health Surcharge
 * tier changes; there it drops, so a net amount can match more than one salary.
 * The range is cut at those points and each piece, where net pay only rises,
 * is searched to the cent. The first piece that reaches the target holds the
 * lowest salary.
 */
export function solveNetToGross(
  input: Omit<CalculatorInput, "basicSalary">,
  targetNet: number,
  rates: StatutoryConfigBundle,
  month: string,
): NetToGrossResult | null {
  const target = toCents(targetNet);
  const resultAt = (cents: number) =>
    calculatePay({ ...input, basicSalary: fromCents(cents) }, rates, month);
  const netAt = (cents: number) =>
    toCents(calculatorPayslip({ ...input, basicSalary: fromCents(cents) }, rates, month).netPay);

  const assessableAllowances = toCents(
    input.taxableAllowances +
      (input.nonTaxableCountsForNis ? input.nonTaxableAllowances : 0),
  );
  const maximum = toCents(CALCULATOR_MAX_AMOUNT);
  const starts = new Set<number>([0]);
  const addStart = (earningsCents: number) => {
    const start = earningsCents - assessableAllowances;
    if (start > 0 && start < maximum) starts.add(start);
  };
  for (const band of [...rates.nisClasses, ...rates.classZRates]) {
    addStart(toCents(Number(band.monthlyMin)));
    if (band.monthlyMax != null) addStart(toCents(Number(band.monthlyMax)) + 1);
  }
  if (rates.health) {
    addStart(toCents(Number(rates.health.monthlyEarningsThreshold)) + 1);
  }

  const ordered = [...starts].sort((a, b) => a - b);
  let lowest: number | null = null;
  const others: number[] = [];

  ordered.forEach((start, index) => {
    const end = (ordered[index + 1] ?? maximum + 1) - 1;
    if (netAt(end) < target) return;
    // A later piece that starts above the target cannot match it exactly.
    if (lowest != null && netAt(start) > target) return;
    let low = start;
    let high = end;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (netAt(middle) >= target) high = middle;
      else low = middle + 1;
    }
    // Rounding gives a few neighbouring cents the same net pay. Prefer the
    // whole-dollar salary among them: 18,000.00 rather than 17,999.99.
    const net = netAt(low);
    const wholeDollar = Math.ceil(low / 100) * 100;
    const salary =
      wholeDollar <= end && netAt(wholeDollar) === net ? wholeDollar : low;
    if (lowest == null) lowest = salary;
    else if (net === target) others.push(fromCents(salary));
  });

  if (lowest == null) return null;
  const result = resultAt(lowest);
  return {
    result,
    difference: fromCents(toCents(result.netPay) - target),
    otherSalaries: others,
  };
}

/** Parse a typed amount. Blank is zero; anything unusable is null. */
export function parseCalculatorAmount(
  value: string,
  maximum = CALCULATOR_MAX_AMOUNT,
): number | null {
  const cleaned = value.replaceAll(",", "").replace(/^\s*\$/, "").trim();
  if (cleaned === "") return 0;
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount <= maximum ? amount : null;
}
