/**
 * Tax-year period PAYE (Trinidad & Tobago calendar year: 1 Jan – 31 Dec).
 *
 * Canonical live withholding model — aligns payslips with the Annual PAYE
 * Projection worksheet:
 *
 *   estimated annual taxable
 *     = prior taxable (when recognized)
 *     + current-employer YTD before this period
 *     + this period taxable
 *     + this period taxable × remaining periods after this one
 *
 *   remaining tax
 *     = annual tax on chargeable
 *     − PAYE already recognized (prior when allowed + current employer before)
 *
 *   period PAYE
 *     = max(0, remaining tax ÷ periods still to collect including this one)
 *
 * Never blind-annualizes monthly × 12 for mid-year joiners.
 * Never produces a negative PAYE refund automatically.
 */

import {
  computeTaxOnChargeableIncome,
  type PayeContributionResult,
  type PayeTaxConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import type { Td1Resolution } from "@/src/modules/payroll/lib/td1-resolution";
import {
  countEmploymentMonthlyPeriods,
  type PayFrequencyCode,
} from "@/src/modules/payroll/lib/remaining-payroll-periods";
import { toStatutoryAsOfDate } from "@/src/modules/payroll/lib/statutory-as-of";

export type PayePositionStatus =
  | "NORMAL"
  | "POSSIBLE_OVERDEDUCTION"
  | "POSSIBLE_UNDERDEDUCTION"
  | "PRIOR_EMPLOYMENT_DATA_REQUIRED"
  | "TD1_REQUIRED"
  | "BIR_REVIEW_REQUIRED";

export type PreviousEmploymentStatusCode =
  | "NO_PREVIOUS_EMPLOYMENT"
  | "PREVIOUS_EMPLOYMENT"
  | "UNKNOWN_PREVIOUS_INCOME";

export type TaxYearPeriodPayeInput = {
  taxYear: number;
  periodStart: Date;
  periodEnd: Date;
  /** Employee hire / employment start with this employer. */
  employmentStartDate: Date | string | null;
  employmentEndDate?: Date | string | null;
  payFrequency?: PayFrequencyCode;
  config: PayeTaxConfigInput;
  /** Personal allowance override from TD1 / profile; null = statutory. */
  personalAllowanceOverride?: number | null;
  periodTaxableEarnings: number;
  /**
   * Pay rules: a bonus in this period counted once. It is not part of
   * `periodTaxableEarnings`, so it is not repeated for the months left.
   */
  oneOffTaxable?: number;
  currentEmployerTaxableYtdBefore: number;
  currentEmployerPayePaidYtdBefore: number;
  /** Verified prior-employer taxable (0 when not recognized). */
  priorTaxableYtd?: number;
  priorPayePaidYtd?: number;
  previousEmploymentStatus?: PreviousEmploymentStatusCode | null;
  /** When true, prior figures may enter the estimate. */
  recognizePriorEmployment?: boolean;
  employeeNisWeekly?: number;
  /**
   * Pay rules: weeks the weekly NIS is counted for before any NIS has been
   * paid this year (52, as before, or the Mondays employed this year).
   */
  nisEstimateWeeks?: number;
  nisEmployeePaidYtdBefore?: number;
  periodNisEmployee?: number;
  otherApprovedDeductionsAnnual?: number;
  priorOtherApprovedYtd?: number;
  td1Submitted?: boolean;
  birDirectionPresent?: boolean;
  /** When set, replaces personal allowance, NIS allowance, and other TD1 maths. */
  td1?: Td1Resolution;
};

export type TaxYearPeriodPayeResult = PayeContributionResult & {
  method: "TAX_YEAR_PROJECTION";
  taxYear: number;
  periodsInEmploymentYear: number;
  periodsElapsedIncludingThis: number;
  remainingPeriodsAfterThis: number;
  remainingPeriodsIncludingThis: number;
  ytdTaxableIncomeToDate: number;
  projectedRemainingTaxable: number;
  projectedAnnualTaxable: number;
  payePaidYtdBefore: number;
  remainingTaxLiability: number;
  periodPaye: number;
  payePositionStatus: PayePositionStatus;
  projectedOverDeduction: number;
  nisPaidYtd: number;
  nisDeductibleSource: "ytd_paid" | "weekly_annualized";
  warnings: string[];
  explain: {
    employmentStartUsed: string | null;
    formula: string;
    recognizedPriorTaxable: number;
    recognizedPriorPaye: number;
  };
};

function utcDay(value: Date | string): Date {
  return toStatutoryAsOfDate(value);
}

/**
 * Whether live payslip should use tax-year projection instead of blind ×12.
 * Mid-year joiners and cumulative / previous-income methods always use it.
 */
export function shouldUseTaxYearPeriodPaye(input: {
  taxCalculationMethod?: string | null;
  cumulativeCalculationEnabled?: boolean;
  employmentStartDate?: Date | string | null;
  taxYear: number;
  /** Pay rules: EMPLOYED_MONTHS (as before) puts a mid-year hire on the projection; FULL_YEAR doesn't. */
  midYearPaye?: "EMPLOYED_MONTHS" | "FULL_YEAR";
}): boolean {
  if (input.cumulativeCalculationEnabled) {
    return true;
  }
  const method = input.taxCalculationMethod ?? "";
  if (
    method === "STANDARD_CUMULATIVE" ||
    method === "PREVIOUS_INCOME_INCLUDED"
  ) {
    return true;
  }

  const hire = input.employmentStartDate
    ? utcDay(input.employmentStartDate)
    : null;
  if (input.midYearPaye !== "FULL_YEAR" && hire && hire.getUTCFullYear() === input.taxYear) {
    const yearStart = new Date(Date.UTC(input.taxYear, 0, 1));
    if (hire.getTime() > yearStart.getTime()) {
      return true;
    }
  }

  return false;
}

export function computeTaxYearPeriodPaye(
  input: TaxYearPeriodPayeInput,
): TaxYearPeriodPayeResult {
  const warnings: string[] = [];
  const periodTaxable = Math.max(0, input.periodTaxableEarnings);
  const oneOff = roundToCents(Math.max(0, input.oneOffTaxable ?? 0));
  const currentTaxableBefore = Math.max(0, input.currentEmployerTaxableYtdBefore);
  const currentPayeBefore = Math.max(0, input.currentEmployerPayePaidYtdBefore);

  const status = input.previousEmploymentStatus ?? null;
  const recognizePrior =
    input.recognizePriorEmployment === true &&
    status !== "UNKNOWN_PREVIOUS_INCOME";

  if (status === "UNKNOWN_PREVIOUS_INCOME") {
    warnings.push(
      "Previous employment status is Unknown — prior income is not assumed to be zero. Review required before relying on this PAYE estimate.",
    );
  }

  if (
    status === "PREVIOUS_EMPLOYMENT" &&
    !recognizePrior &&
    (input.priorTaxableYtd ?? 0) <= 0 &&
    (input.priorPayePaidYtd ?? 0) <= 0
  ) {
    warnings.push(
      "Previous employment indicated but verified prior YTD is missing.",
    );
  }

  const priorTaxable = recognizePrior
    ? Math.max(0, input.priorTaxableYtd ?? 0)
    : 0;
  const priorPaye = recognizePrior ? Math.max(0, input.priorPayePaidYtd ?? 0) : 0;

  const periodCounts = countEmploymentMonthlyPeriods({
    taxYear: input.taxYear,
    employmentStartDate: input.employmentStartDate,
    employmentEndDate: input.employmentEndDate ?? null,
    periodEnd: input.periodEnd,
  });

  const remainingIncludingThis = Math.max(
    1,
    periodCounts.remainingPeriodsIncludingThis,
  );
  const remainingAfterThis = Math.max(0, periodCounts.remainingPeriodsAfterThis);

  // Project remaining months after this period at the current period package.
  const projectedRemainingTaxable = roundToCents(
    periodTaxable * remainingAfterThis,
  );
  const ytdTaxableIncomeToDate = roundToCents(
    priorTaxable + currentTaxableBefore + periodTaxable + oneOff,
  );
  const projectedAnnualTaxable = roundToCents(
    ytdTaxableIncomeToDate + projectedRemainingTaxable,
  );

  const nisBefore = Math.max(0, input.nisEmployeePaidYtdBefore ?? 0);
  const periodNis = Math.max(0, input.periodNisEmployee ?? 0);
  const nisPaidYtd = roundToCents(nisBefore + periodNis);

  let employeeNisAnnual: number;
  let nisDeductibleSource: "ytd_paid" | "weekly_annualized";

  if (nisPaidYtd > 0 && periodCounts.periodsElapsedIncludingThis > 0) {
    const projectedRemainingNis = periodNis * remainingAfterThis;
    employeeNisAnnual = roundToCents(nisPaidYtd + projectedRemainingNis);
    nisDeductibleSource = "ytd_paid";
  } else {
    const weekly = Math.max(0, input.employeeNisWeekly ?? 0);
    employeeNisAnnual = roundToCents(weekly * (input.nisEstimateWeeks ?? 52));
    nisDeductibleSource = "weekly_annualized";
  }

  const nisDeductibleGross = roundToCents(
    employeeNisAnnual * input.config.nisDeductiblePortion,
  );
  let otherApprovedDeductions = roundToCents(
    Math.max(0, input.otherApprovedDeductionsAnnual ?? 0) +
      (recognizePrior ? Math.max(0, input.priorOtherApprovedYtd ?? 0) : 0),
  );
  const combinedBeforeCap = roundToCents(
    nisDeductibleGross + otherApprovedDeductions,
  );
  let approvedDeductionsApplied = roundToCents(
    Math.min(combinedBeforeCap, input.config.approvedDeductionCapAnnual),
  );
  let nisDeductible = roundToCents(
    Math.min(nisDeductibleGross, approvedDeductionsApplied),
  );

  let personalAllowance =
    input.personalAllowanceOverride != null &&
    Number.isFinite(input.personalAllowanceOverride)
      ? Math.max(0, input.personalAllowanceOverride)
      : input.config.personalAllowanceAnnual;

  let chargeableIncome = roundToCents(
    Math.max(
      0,
      projectedAnnualTaxable - personalAllowance - approvedDeductionsApplied,
    ),
  );

  let annualTax = computeTaxOnChargeableIncome(
    chargeableIncome,
    input.config.brackets,
  );

  if (input.td1) {
    if ((input.priorOtherApprovedYtd ?? 0) > 0) {
      warnings.push(
        "Prior-employer qualifying contributions were not added on top of the annual TD1.",
      );
    }
    personalAllowance = input.td1.personalAllowance;
    employeeNisAnnual = input.td1.projectedEmployeeNisAnnual;
    nisDeductible = input.td1.allowableNis;
    otherApprovedDeductions = input.td1.otherEligibleDeductions;
    approvedDeductionsApplied = roundToCents(
      input.td1.qualifyingContributionsApplied +
        input.td1.separateDeductionsApplied,
    );
    chargeableIncome = roundToCents(
      Math.max(0, projectedAnnualTaxable - input.td1.annualDeductionsApplied),
    );
    annualTax = roundToCents(
      Math.max(
        0,
        computeTaxOnChargeableIncome(chargeableIncome, input.config.brackets) -
          input.td1.taxCreditsApplied,
      ),
    );
    for (const warning of input.td1.warnings) {
      warnings.push(warning);
    }
  }

  const payePaidYtdBefore = roundToCents(priorPaye + currentPayeBefore);
  const remainingTaxLiability = roundToCents(annualTax - payePaidYtdBefore);
  // A bonus counted once is charged in full now: the year's tax with it, less
  // the year's tax without it. The usual pay's tax is still spread.
  let usualPaye = roundToCents(
    Math.max(0, remainingTaxLiability) / remainingIncludingThis,
  );
  let bonusPaye = 0;
  if (oneOff > 0) {
    const deductions = input.td1
      ? input.td1.annualDeductionsApplied
      : personalAllowance + approvedDeductionsApplied;
    const taxWithout = Math.max(
      0,
      computeTaxOnChargeableIncome(
        roundToCents(Math.max(0, projectedAnnualTaxable - oneOff - deductions)),
        input.config.brackets,
      ) - (input.td1?.taxCreditsApplied ?? 0),
    );
    const leftWithout = roundToCents(Math.max(0, taxWithout - payePaidYtdBefore));
    usualPaye = roundToCents(leftWithout / remainingIncludingThis);
    bonusPaye = roundToCents(Math.max(0, remainingTaxLiability) - leftWithout);
  }
  const periodPaye = roundToCents(usualPaye + bonusPaye);

  const projectedOverDeduction = roundToCents(
    Math.max(0, payePaidYtdBefore - annualTax),
  );

  let payePositionStatus: PayePositionStatus = "NORMAL";
  if (status === "UNKNOWN_PREVIOUS_INCOME") {
    payePositionStatus = "PRIOR_EMPLOYMENT_DATA_REQUIRED";
  } else if (
    status === "PREVIOUS_EMPLOYMENT" &&
    !recognizePrior
  ) {
    payePositionStatus = "PRIOR_EMPLOYMENT_DATA_REQUIRED";
  } else if (projectedOverDeduction > 0) {
    payePositionStatus = "POSSIBLE_OVERDEDUCTION";
    warnings.push(
      `Estimated annual tax ${annualTax.toFixed(2)} is below PAYE already recognized ${payePaidYtdBefore.toFixed(2)} (projected over-deduction ${projectedOverDeduction.toFixed(2)}). Pay rules (Settings → Statutory rates) decide whether it is refunded in payroll.`,
    );
  } else if (
    remainingTaxLiability > 0 &&
    periodPaye > (periodTaxable + oneOff) * 0.4
  ) {
    payePositionStatus = "POSSIBLE_UNDERDEDUCTION";
    warnings.push(
      "Period PAYE is catching up a material under-withholding relative to taxable pay — confirm prior YTD and salary history.",
    );
  }

  if (input.td1Submitted === false && otherApprovedDeductions > 0) {
    warnings.push("TD1 deductions applied but TD1 is not marked submitted.");
  }
  if (input.birDirectionPresent) {
    // Direction present is informational; special methods handled elsewhere.
  }

  const hireUsed = periodCounts.employmentStartUsed;

  return {
    method: "TAX_YEAR_PROJECTION",
    taxYear: input.taxYear,
    periodsInEmploymentYear: periodCounts.periodsInEmploymentYear,
    periodsElapsedIncludingThis: periodCounts.periodsElapsedIncludingThis,
    remainingPeriodsAfterThis: remainingAfterThis,
    remainingPeriodsIncludingThis: remainingIncludingThis,
    ytdTaxableIncomeToDate,
    projectedRemainingTaxable,
    projectedAnnualTaxable,
    payePaidYtdBefore,
    remainingTaxLiability,
    periodPaye,
    ...(oneOff > 0 ? { usualPaye, bonusPaye } : {}),
    payePositionStatus,
    projectedOverDeduction,
    nisPaidYtd,
    nisDeductibleSource,
    warnings,
    explain: {
      employmentStartUsed: hireUsed,
      formula:
        "prior(recognized) + current YTD before + this period + (this period × remaining after) → chargeable → annual tax − PAYE paid → ÷ remaining periods including this",
      recognizedPriorTaxable: priorTaxable,
      recognizedPriorPaye: priorPaye,
    },
    annualTaxableIncome: projectedAnnualTaxable,
    personalAllowance,
    employeeNisAnnual,
    nisDeductible,
    otherApprovedDeductions,
    approvedDeductionsApplied,
    chargeableIncome,
    annualTax,
    monthlyPaye: periodPaye,
    ...(input.td1 ? { td1: input.td1 } : {}),
  };
}
