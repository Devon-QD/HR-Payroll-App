import { roundToCents } from "@/src/modules/payroll/lib/money";

/**
 * Contract gratuity calculation — policy-driven (TT MoF/IRD defaults via GratuityPolicy).
 *
 * Primary formula (PCT_OF_TERM_EARNINGS):
 *   Eligible = monthly base × contract months. The monthly base is base
 *   salary, plus allowances marked "included in gratuity" when the policy
 *   says so. A part month counts whole, or by its days, per the policy.
 *   Gross = Eligible × rate%
 * Tax (TIERED, IRD):
 *   25% on first band, 30% on remainder (no personal allowance)
 */

export type GratuityAllowanceInput = {
  amount: number | string;
  frequency: string;
  includedInGratuity: boolean;
};

export type GratuityFormulaKind =
  | "PCT_OF_TERM_EARNINGS"
  | "PCT_OF_FINAL_MONTHLY_YEARS"
  | "DAYS_PER_YEAR"
  | "FLAT_AMOUNT"
  | "MANUAL";

export type GratuityTaxMode = "NONE" | "FLAT" | "TIERED";

export type GratuityTaxBandInput = {
  /** Inclusive upper bound; null/undefined = open-ended remainder. */
  upToAmount: number | string | null;
  ratePercent: number | string;
};

/** How a part month counts towards gratuity. */
export const GRATUITY_PART_MONTH_BASES = ["WHOLE_MONTH", "BY_DAYS"] as const;
export type GratuityPartMonthBasis = (typeof GRATUITY_PART_MONTH_BASES)[number];

export const GRATUITY_PART_MONTH_LABEL: Record<GratuityPartMonthBasis, string> = {
  WHOLE_MONTH: "A part month counts as a whole month",
  BY_DAYS: "A part month counts by its days (for example 15 days of a 30-day month is half a month)",
};

export function parseGratuityPartMonthBasis(value: unknown): GratuityPartMonthBasis {
  return value === "BY_DAYS" ? "BY_DAYS" : "WHOLE_MONTH";
}

/** How years of service are counted (formulas that use years). */
export const GRATUITY_YEARS_ROUNDINGS = ["TWO_DECIMALS", "EXACT", "WHOLE_YEARS"] as const;
export type GratuityYearsRounding = (typeof GRATUITY_YEARS_ROUNDINGS)[number];

export const GRATUITY_YEARS_ROUNDING_LABEL: Record<GratuityYearsRounding, string> = {
  TWO_DECIMALS: "Rounded to 2 decimals (for example 2.42 years)",
  EXACT: "Exactly (months ÷ 12, not rounded)",
  WHOLE_YEARS: "Whole years completed only (2 years 5 months is 2 years)",
};

export function parseGratuityYearsRounding(value: unknown): GratuityYearsRounding {
  return (GRATUITY_YEARS_ROUNDINGS as readonly string[]).includes(value as string) ? (value as GratuityYearsRounding) : "TWO_DECIMALS";
}

/** How the months of a contract that ends early are counted. */
export const GRATUITY_EARLY_EXIT_MONTHS = ["WITH_PART_MONTH", "COMPLETED_MONTHS", "PART_AS_WHOLE"] as const;
export type GratuityEarlyExitMonths = (typeof GRATUITY_EARLY_EXIT_MONTHS)[number];

export const GRATUITY_EARLY_EXIT_MONTHS_LABEL: Record<GratuityEarlyExitMonths, string> = {
  WITH_PART_MONTH: "Whole months worked plus the part of the last month, by its days",
  COMPLETED_MONTHS: "Whole months worked only; the part of the last month doesn't count",
  PART_AS_WHOLE: "Whole months worked, and the part of the last month counts as a whole month",
};

export function parseGratuityEarlyExitMonths(value: unknown): GratuityEarlyExitMonths {
  return (GRATUITY_EARLY_EXIT_MONTHS as readonly string[]).includes(value as string) ? (value as GratuityEarlyExitMonths) : "WITH_PART_MONTH";
}

/** Months worked (with the part of the last month), counted the policy's way. */
export function earlyExitMonths(worked: number, method: GratuityEarlyExitMonths = "WITH_PART_MONTH"): number {
  if (method === "COMPLETED_MONTHS") return Math.floor(worked + 1e-9);
  if (method === "PART_AS_WHOLE") return Math.ceil(worked - 1e-9);
  return worked;
}

/** Years of service from months, counted the policy's way. */
export function serviceYearsFrom(months: number, rounding: GratuityYearsRounding = "TWO_DECIMALS"): number {
  if (rounding === "EXACT") return months / 12;
  if (rounding === "WHOLE_YEARS") return Math.floor(months / 12 + 1e-9);
  return roundMoney(months / 12);
}

export type GratuityPolicyInput = {
  /** Gratuity from posted payroll: unpaid leave lowers the earnings counted. */
  unpaidLeaveReducesBase?: boolean;
  serviceYearsRounding?: GratuityYearsRounding;
  earlyExitMonths?: GratuityEarlyExitMonths;
  /** Count allowances marked "included in gratuity", not only base salary. */
  includeAllowances?: boolean;
  partMonthBasis?: GratuityPartMonthBasis;
  formulaKind: GratuityFormulaKind;
  defaultRatePercent: number | string;
  taxMode: GratuityTaxMode;
  flatTaxRatePercent?: number | string | null;
  applyPersonalAllowance?: boolean;
  minServiceMonths?: number | null;
  daysPerYearOfService?: number | string | null;
  daysInYearBasis?: number | null;
  taxBands?: GratuityTaxBandInput[];
};

export type ContractGratuityEstimate = {
  contractMonths: number;
  serviceYears: number;
  monthlyEligibleEarnings: number;
  estimatedGrossEarnings: number;
  estimatedGrossGratuity: number;
  estimatedTax: number;
  estimatedNetGratuity: number;
  ratePercent: number;
  formulaKind: GratuityFormulaKind;
  taxMode: GratuityTaxMode;
  ineligibleReason: string | null;
};

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/** Inclusive month span aligned with leave entitlement proration. */
export function inclusiveContractMonths(
  startDate: Date,
  endDate: Date,
): number {
  const start = startOfUtcDay(startDate);
  const end = startOfUtcDay(endDate);

  if (end < start) {
    throw new Error("Contract end date cannot be before its start date.");
  }

  const months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());

  const partialMonth = end.getUTCDate() >= start.getUTCDate() ? 1 : 0;

  return Math.max(1, months + partialMonth);
}

export function roundMoney(value: number): number {
  return roundToCents(value);
}

function addMonths(date: Date, months: number): Date {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const days = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), days));
  return target;
}

/** Whole months worked plus the days of the last part month, both days included. */
export function monthsWorked(start: Date, lastDay: Date): number {
  const after = new Date(startOfUtcDay(lastDay).getTime() + 86_400_000);
  const from0 = startOfUtcDay(start);
  if (after <= from0) return 0;
  let whole = inclusiveContractMonths(from0, startOfUtcDay(lastDay));
  while (whole > 0 && addMonths(from0, whole) > after) whole -= 1;
  const from = addMonths(from0, whole);
  const to = addMonths(from0, whole + 1);
  return whole + (after.getTime() - from.getTime()) / (to.getTime() - from.getTime());
}

/** An allowance as a monthly amount (one-time allowances count nothing). */
function monthlyAllowance(allowance: GratuityAllowanceInput): number {
  const amount = Number(allowance.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  switch (allowance.frequency) {
    case "WEEKLY":
      return (amount * 52) / 12;
    case "BIWEEKLY":
    case "FORTNIGHTLY":
      return (amount * 26) / 12;
    case "ANNUAL":
      return amount / 12;
    case "ONE_TIME":
      return 0;
    default:
      return amount;
  }
}

/**
 * Monthly earnings base for gratuity: base salary, plus the allowances
 * marked "included in gratuity" when the policy counts them.
 */
export function monthlyEligibleEarnings(
  baseSalary: number,
  allowances: GratuityAllowanceInput[] = [],
  includeAllowances = false,
): number {
  if (!includeAllowances) return baseSalary;
  return allowances
    .filter((allowance) => allowance.includedInGratuity)
    .reduce((sum, allowance) => sum + monthlyAllowance(allowance), baseSalary);
}

/** IRD-style progressive tax on contract gratuity (no personal allowance). */
export function calculateGratuityTax({
  grossGratuity,
  taxMode,
  flatTaxRatePercent = 0,
  taxBands = [],
}: {
  grossGratuity: number;
  taxMode: GratuityTaxMode;
  flatTaxRatePercent?: number | string | null;
  taxBands?: GratuityTaxBandInput[];
}): number {
  if (!Number.isFinite(grossGratuity) || grossGratuity <= 0) {
    return 0;
  }

  if (taxMode === "NONE") {
    return 0;
  }

  if (taxMode === "FLAT") {
    const rate = Number(flatTaxRatePercent ?? 0);
    if (!Number.isFinite(rate) || rate < 0) {
      return 0;
    }
    return roundMoney(grossGratuity * (rate / 100));
  }

  const bands = [...taxBands]
    .map((band, index) => ({
      upTo:
        band.upToAmount == null || band.upToAmount === ""
          ? null
          : Number(band.upToAmount),
      rate: Number(band.ratePercent),
      index,
    }))
    .filter((band) => Number.isFinite(band.rate) && band.rate >= 0)
    .sort((a, b) => {
      if (a.upTo == null && b.upTo == null) return a.index - b.index;
      if (a.upTo == null) return 1;
      if (b.upTo == null) return -1;
      return a.upTo - b.upTo;
    });

  if (bands.length === 0) {
    return 0;
  }

  let remaining = grossGratuity;
  let previousCap = 0;
  let tax = 0;

  for (const band of bands) {
    if (remaining <= 0) {
      break;
    }

    const bandWidth =
      band.upTo == null ? remaining : Math.max(0, band.upTo - previousCap);
    const taxableInBand = Math.min(remaining, bandWidth);
    tax += taxableInBand * (band.rate / 100);
    remaining -= taxableInBand;

    if (band.upTo != null) {
      previousCap = band.upTo;
    }
  }

  return roundMoney(tax);
}

export function calculateContractGratuity({
  startDate,
  endDate,
  baseSalary,
  allowances = [],
  ratePercent,
  policy,
  flatAmount,
  manualGross,
  eligibleGrossEarningsOverride,
  serviceMonths,
}: {
  startDate: Date;
  endDate: Date;
  baseSalary: number | string;
  allowances?: GratuityAllowanceInput[];
  /** Contract override; falls back to policy.defaultRatePercent. */
  ratePercent?: number | string | null;
  policy: GratuityPolicyInput;
  flatAmount?: number | string | null;
  manualGross?: number | string | null;
  /**
   * When set (final settlement from posted payroll), replaces
   * monthly × months as the eligible gross earnings base.
   */
  eligibleGrossEarningsOverride?: number | string | null;
  /** Exact months worked, part months included, when the contract ends early. */
  serviceMonths?: number | null;
}): ContractGratuityEstimate {
  const salary = Number(baseSalary);
  const rate = Number(
    ratePercent != null && ratePercent !== ""
      ? ratePercent
      : policy.defaultRatePercent,
  );

  if (!Number.isFinite(salary) || salary < 0) {
    throw new Error("Base salary must be a valid number.");
  }

  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error("Gratuity rate must be a valid number.");
  }

  const contractMonths = inclusiveContractMonths(startDate, endDate);
  const countedMonths =
    serviceMonths != null
      ? earlyExitMonths(serviceMonths, policy.earlyExitMonths)
      : policy.partMonthBasis === "BY_DAYS"
        ? monthsWorked(startDate, endDate)
        : contractMonths;
  const serviceYears = serviceYearsFrom(countedMonths, policy.serviceYearsRounding);
  const monthly = monthlyEligibleEarnings(salary, allowances, policy.includeAllowances === true);
  const overrideGross =
    eligibleGrossEarningsOverride != null &&
    eligibleGrossEarningsOverride !== ""
      ? Number(eligibleGrossEarningsOverride)
      : null;
  const estimatedGrossEarnings = roundMoney(
    overrideGross != null && Number.isFinite(overrideGross) && overrideGross >= 0
      ? overrideGross
      : monthly * countedMonths,
  );

  let ineligibleReason: string | null = null;
  if (
    policy.minServiceMonths != null &&
    countedMonths < policy.minServiceMonths
  ) {
    ineligibleReason = `Minimum service of ${policy.minServiceMonths} months not met (${Math.floor(countedMonths)} months).`;
  }

  let estimatedGrossGratuity = 0;

  switch (policy.formulaKind) {
    case "PCT_OF_TERM_EARNINGS":
      estimatedGrossGratuity = roundMoney(
        estimatedGrossEarnings * (rate / 100),
      );
      break;
    case "PCT_OF_FINAL_MONTHLY_YEARS":
      estimatedGrossGratuity = roundMoney(
        monthly * serviceYears * (rate / 100),
      );
      break;
    case "DAYS_PER_YEAR": {
      const daysPerYear = Number(policy.daysPerYearOfService ?? 15);
      const daysBasis = Number(policy.daysInYearBasis ?? 26);
      if (!Number.isFinite(daysPerYear) || daysPerYear < 0) {
        throw new Error("daysPerYearOfService must be a valid number.");
      }
      if (!Number.isFinite(daysBasis) || daysBasis <= 0) {
        throw new Error("daysInYearBasis must be a positive number.");
      }
      const daily = monthly / daysBasis;
      estimatedGrossGratuity = roundMoney(
        daily * daysPerYear * serviceYears,
      );
      break;
    }
    case "FLAT_AMOUNT": {
      const flat = Number(flatAmount ?? 0);
      if (!Number.isFinite(flat) || flat < 0) {
        throw new Error("Flat gratuity amount must be a valid number.");
      }
      estimatedGrossGratuity = roundMoney(flat);
      break;
    }
    case "MANUAL": {
      const manual = Number(manualGross ?? 0);
      if (!Number.isFinite(manual) || manual < 0) {
        throw new Error("Manual gratuity amount must be a valid number.");
      }
      estimatedGrossGratuity = roundMoney(manual);
      break;
    }
    default:
      throw new Error(`Unsupported gratuity formula: ${policy.formulaKind}`);
  }

  if (ineligibleReason) {
    estimatedGrossGratuity = 0;
  }

  const estimatedTax = calculateGratuityTax({
    grossGratuity: estimatedGrossGratuity,
    taxMode: policy.taxMode,
    flatTaxRatePercent: policy.flatTaxRatePercent,
    taxBands: policy.taxBands,
  });

  const estimatedNetGratuity = roundMoney(
    estimatedGrossGratuity - estimatedTax,
  );

  return {
    contractMonths,
    serviceYears,
    monthlyEligibleEarnings: roundMoney(monthly),
    estimatedGrossEarnings,
    estimatedGrossGratuity,
    estimatedTax,
    estimatedNetGratuity,
    ratePercent: rate,
    formulaKind: policy.formulaKind,
    taxMode: policy.taxMode,
    ineligibleReason,
  };
}

/**
 * @deprecated Prefer {@link calculateContractGratuity} with a policy.
 * Kept for contract form / callers that still pass flat tax rate.
 */
export function calculateContractGratuityEstimate({
  startDate,
  endDate,
  baseSalary,
  allowances = [],
  gratuityRate,
  gratuityTaxRate = 0,
}: {
  startDate: Date;
  endDate: Date;
  baseSalary: number | string;
  allowances?: GratuityAllowanceInput[];
  gratuityRate: number | string;
  gratuityTaxRate?: number | string | null;
}): Omit<
  ContractGratuityEstimate,
  "serviceYears" | "ratePercent" | "formulaKind" | "taxMode" | "ineligibleReason"
> & {
  contractMonths: number;
  monthlyEligibleEarnings: number;
  estimatedGrossEarnings: number;
  estimatedGrossGratuity: number;
  estimatedTax: number;
  estimatedNetGratuity: number;
} {
  const result = calculateContractGratuity({
    startDate,
    endDate,
    baseSalary,
    allowances,
    ratePercent: gratuityRate,
    policy: {
      formulaKind: "PCT_OF_TERM_EARNINGS",
      defaultRatePercent: gratuityRate,
      taxMode: "FLAT",
      flatTaxRatePercent: gratuityTaxRate ?? 0,
      taxBands: [],
    },
  });

  return {
    contractMonths: result.contractMonths,
    monthlyEligibleEarnings: result.monthlyEligibleEarnings,
    estimatedGrossEarnings: result.estimatedGrossEarnings,
    estimatedGrossGratuity: result.estimatedGrossGratuity,
    estimatedTax: result.estimatedTax,
    estimatedNetGratuity: result.estimatedNetGratuity,
  };
}
