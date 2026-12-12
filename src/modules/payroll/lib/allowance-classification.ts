/**
 * Allowance classification for Trinidad and Tobago payroll.
 *
 * An allowance's name never decides tax. PAYE emoluments, NIS assessable
 * earnings and Health Surcharge earnings are separate. A non-taxable
 * allowance is employment cash, not a TD1 deduction and not a tax credit.
 *
 * Travelling dispensation ceiling: Inland Revenue Division, "Application for
 * Travelling Dispensation" (ird.gov.tt). A dispensation is not granted above
 * $1,500 per month, and it applies only from the date of approval. Any
 * allowance is taxable unless the Board has granted that dispensation.
 * The ceiling is applied only when the allowance is configured as subject
 * to it. A higher approved limit is not invented here.
 */

import { addCents, fromCents, roundToCents, subCents, toCents } from "@/src/modules/payroll/lib/money";
import type { Td4EarningField } from "@/src/modules/payroll/lib/td4-mapping";

export const IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING = 1_500;

export const IRD_TRAVELLING_DISPENSATION_SOURCE =
  "Inland Revenue Division, Application for Travelling Dispensation (ird.gov.tt): allowances are taxable unless the Board grants a travelling dispensation; the dispensation is not granted above $1,500 per month and takes effect only from the approval date.";

export const ALLOWANCE_TAX_CLASSIFICATIONS = [
  "TAXABLE",
  "NON_TAXABLE",
  "PARTIALLY_TAXABLE",
] as const;
export type AllowanceTaxClassification =
  (typeof ALLOWANCE_TAX_CLASSIFICATIONS)[number];

export const ALLOWANCE_TD4_CATEGORIES = [
  "REMUNERATION",
  "COMMISSION",
  "ALLOWANCE_IT76",
  "TRAVEL_ALLOWANCE",
  "OTHER_ALLOWANCE",
  "NOT_REPORTED",
] as const;
export type AllowanceTd4Category = (typeof ALLOWANCE_TD4_CATEGORIES)[number];

const TD4_FIELD_BY_CATEGORY: Record<AllowanceTd4Category, Td4EarningField> = {
  REMUNERATION: "remuneration",
  COMMISSION: "commission",
  ALLOWANCE_IT76: "allowanceIt76",
  TRAVEL_ALLOWANCE: "travelAllowance",
  OTHER_ALLOWANCE: "otherAllowance",
  NOT_REPORTED: "notReported",
};

export type AllowanceEarningKind = "EMOLUMENT" | "REIMBURSEMENT";

/** Treatment for one period. `amount` is that period's cash. */
export type AllowancePeriodInput = {
  amount: number;
  classification: AllowanceTaxClassification;
  payeApplicable: boolean;
  nisApplicable: boolean;
  healthApplicable: boolean;
  earningKind: AllowanceEarningKind;
  approvedExemptLimit: number | null;
  approvalReference: string | null;
  /** Inclusive ISO date the approval starts. */
  approvalEffectiveOn: string | null;
  /** Inclusive ISO date the approval ends. Null means no recorded expiry. */
  approvalExpiresOn: string | null;
  exemptionRequiresApproval: boolean;
  subjectToTravellingDispensationCeiling: boolean;
  travellingDispensationCeiling?: number;
  /** Period date used to test the approval window (YYYY-MM-DD). */
  asOf: string;
  td4Category: AllowanceTd4Category;
};

export type AllowancePeriodSplit = {
  cash: number;
  payeTaxable: number;
  nisAssessable: number;
  healthEarnings: number;
  nonTaxable: number;
  reimbursement: number;
  approvedExempt: number;
  taxableExcess: number;
  /** Reportable on the TD4 Travel Dispensation field. Not every non-taxable amount. */
  travelDispensation: number;
  td4Category: Td4EarningField;
  warnings: string[];
};

export type StoredAllowanceCategoryTreatment = {
  isTaxableDefault: boolean;
  taxClassification: AllowanceTaxClassification;
  payeApplicable: boolean;
  nisApplicable: boolean;
  healthApplicable: boolean;
  approvedExemptLimitMonthly: number | null;
  approvalReference: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  exemptionRequiresApproval: boolean;
  subjectToTravellingDispensationCeiling: boolean;
  td4Category: AllowanceTd4Category;
};

function money(value: number): number {
  return roundToCents(Math.max(0, value));
}

function isoDate(value: string | null): string | null {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function exemptionInForce(
  input: AllowancePeriodInput,
  warnings: string[],
): boolean {
  if (input.classification === "TAXABLE") return false;
  if (!input.exemptionRequiresApproval) {
    if (!input.approvalReference?.trim()) {
      warnings.push(
        "Non-taxable treatment is recorded without a BIR dispensation reference.",
      );
    }
    return true;
  }

  const reference = input.approvalReference?.trim() ?? "";
  const effective = isoDate(input.approvalEffectiveOn);
  const expires = isoDate(input.approvalExpiresOn);
  const asOf = isoDate(input.asOf);

  if (!reference) {
    warnings.push(
      "Missing BIR approval reference. The allowance is treated as taxable.",
    );
    return false;
  }
  if (!effective || !asOf) {
    warnings.push(
      "The dispensation has no effective date. The allowance is treated as taxable until that date is recorded.",
    );
    return false;
  }
  if (asOf < effective) {
    warnings.push(
      "The dispensation is not yet effective. The allowance is treated as taxable.",
    );
    return false;
  }
  if (expires && asOf > expires) {
    warnings.push(
      "The dispensation has expired. The allowance is treated as taxable.",
    );
    return false;
  }
  return true;
}

function zeroSplit(
  input: AllowancePeriodInput,
  warnings: string[],
): AllowancePeriodSplit {
  return {
    cash: 0,
    payeTaxable: 0,
    nisAssessable: 0,
    healthEarnings: 0,
    nonTaxable: 0,
    reimbursement: 0,
    approvedExempt: 0,
    taxableExcess: 0,
    travelDispensation: 0,
    td4Category: TD4_FIELD_BY_CATEGORY[input.td4Category],
    warnings,
  };
}

/**
 * Split one allowance into PAYE, NIS, Health, exempt cash and reimbursement.
 * Arithmetic is in cents.
 */
export function classifyAllowancePeriod(
  input: AllowancePeriodInput,
): AllowancePeriodSplit {
  const warnings: string[] = [];
  const cash = money(input.amount);
  if (cash === 0) return zeroSplit(input, warnings);

  if (input.earningKind === "REIMBURSEMENT") {
    return {
      ...zeroSplit(input, warnings),
      cash,
      reimbursement: cash,
      td4Category: "notReported",
    };
  }

  const cashCents = toCents(cash);
  let exemptCents = 0;

  if (input.classification === "TAXABLE") {
    exemptCents = 0;
  } else if (!exemptionInForce(input, warnings)) {
    exemptCents = 0;
  } else if (input.classification === "PARTIALLY_TAXABLE") {
    if (input.approvedExemptLimit == null) {
      warnings.push(
        "Partially taxable allowance has no approved exempt limit. The full amount is taxable.",
      );
      exemptCents = 0;
    } else {
      exemptCents = Math.min(cashCents, toCents(money(input.approvedExemptLimit)));
    }
  } else if (input.approvedExemptLimit != null) {
    exemptCents = Math.min(cashCents, toCents(money(input.approvedExemptLimit)));
    if (exemptCents < cashCents) {
      warnings.push(
        "The amount paid is above the approved exempt limit. The excess is taxable.",
      );
    }
  } else {
    exemptCents = cashCents;
  }

  if (
    input.subjectToTravellingDispensationCeiling &&
    input.classification !== "TAXABLE" &&
    exemptCents > 0
  ) {
    const ceiling = toCents(
      money(
        input.travellingDispensationCeiling ??
          IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING,
      ),
    );
    if (exemptCents > ceiling) {
      warnings.push(
        `Inland Revenue travelling dispensation is limited to ${fromCents(ceiling).toFixed(2)} per month. The excess is taxable.`,
      );
      exemptCents = ceiling;
    }
  }

  const excessCents = subCents(cashCents, exemptCents);
  const payeCents = input.classification === "TAXABLE"
    ? input.payeApplicable
      ? cashCents
      : 0
    : excessCents;
  const nisCents = input.nisApplicable ? cashCents : 0;
  const healthCents = input.healthApplicable ? cashCents : 0;

  return {
    cash,
    payeTaxable: fromCents(payeCents),
    nisAssessable: fromCents(nisCents),
    healthEarnings: fromCents(healthCents),
    nonTaxable: fromCents(exemptCents),
    reimbursement: 0,
    approvedExempt: fromCents(exemptCents),
    taxableExcess: fromCents(excessCents),
    travelDispensation:
      input.td4Category === "TRAVEL_ALLOWANCE" ? fromCents(exemptCents) : 0,
    td4Category: TD4_FIELD_BY_CATEGORY[input.td4Category],
    warnings,
  };
}

function dateKey(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return isoDate(value.slice(0, 10));
}

function moneyOrNull(
  value: { toString(): string } | number | null | undefined,
): number | null {
  if (value == null) return null;
  const parsed = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(parsed) ? money(parsed) : null;
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Map a stored allowance category onto the classification record. Unknown values fall back to the legacy taxable flag. */
export function storedTreatmentFromFields(input: {
  isTaxableDefault: boolean;
  taxClassification: string;
  payeApplicable: boolean;
  nisApplicable: boolean;
  healthApplicable: boolean;
  approvedExemptLimitMonthly?: { toString(): string } | number | null;
  birApprovalReference?: string | null;
  effectiveFrom?: Date | string | null;
  effectiveTo?: Date | string | null;
  exemptionRequiresApproval: boolean;
  subjectToTravellingDispensationCeiling: boolean;
  td4Category: string;
}): StoredAllowanceCategoryTreatment {
  const fallback = input.isTaxableDefault ? "TAXABLE" : "NON_TAXABLE";
  return {
    isTaxableDefault: input.isTaxableDefault,
    taxClassification: oneOf(
      input.taxClassification,
      ALLOWANCE_TAX_CLASSIFICATIONS,
      fallback,
    ),
    payeApplicable: input.payeApplicable,
    nisApplicable: input.nisApplicable,
    healthApplicable: input.healthApplicable,
    approvedExemptLimitMonthly: moneyOrNull(input.approvedExemptLimitMonthly),
    approvalReference: input.birApprovalReference?.trim() || null,
    effectiveFrom: dateKey(input.effectiveFrom),
    effectiveTo: dateKey(input.effectiveTo),
    exemptionRequiresApproval: input.exemptionRequiresApproval,
    subjectToTravellingDispensationCeiling:
      input.subjectToTravellingDispensationCeiling,
    td4Category: oneOf(input.td4Category, ALLOWANCE_TD4_CATEGORIES, "OTHER_ALLOWANCE"),
  };
}

function legacyTreatment(
  contractIsTaxable: boolean,
  asOf: string,
  td4Category: AllowanceTd4Category,
): AllowancePeriodInput {
  return {
    amount: 0,
    classification: contractIsTaxable ? "TAXABLE" : "NON_TAXABLE",
    payeApplicable: contractIsTaxable,
    nisApplicable: contractIsTaxable,
    healthApplicable: contractIsTaxable,
    earningKind: "EMOLUMENT",
    approvedExemptLimit: null,
    approvalReference: null,
    approvalEffectiveOn: null,
    approvalExpiresOn: null,
    exemptionRequiresApproval: false,
    subjectToTravellingDispensationCeiling: false,
    asOf,
    td4Category,
  };
}

function isSimpleLegacyCategory(
  category: StoredAllowanceCategoryTreatment,
): boolean {
  const taxable = category.isTaxableDefault;
  return (
    category.taxClassification === (taxable ? "TAXABLE" : "NON_TAXABLE") &&
    category.payeApplicable === taxable &&
    category.nisApplicable === taxable &&
    category.healthApplicable === taxable &&
    !category.exemptionRequiresApproval &&
    !category.subjectToTravellingDispensationCeiling &&
    category.approvedExemptLimitMonthly == null
  );
}

/**
 * Contract lines created before classification keep their own taxable checkbox
 * when the category is still that simple yes/no setup. A partial exemption,
 * a required dispensation, or separate PAYE and NIS flags use the category.
 */
export function resolveContractAllowanceTreatment(input: {
  contractIsTaxable: boolean;
  asOf: string;
  category: StoredAllowanceCategoryTreatment | null;
}): AllowancePeriodInput {
  const category = input.category;
  if (!category || isSimpleLegacyCategory(category)) {
    return legacyTreatment(
      input.contractIsTaxable,
      input.asOf,
      category?.td4Category ?? "OTHER_ALLOWANCE",
    );
  }

  if (
    input.contractIsTaxable &&
    category.taxClassification === "NON_TAXABLE"
  ) {
    return legacyTreatment(true, input.asOf, category.td4Category);
  }

  return {
    amount: 0,
    classification: category.taxClassification,
    payeApplicable: category.payeApplicable,
    nisApplicable: category.nisApplicable,
    healthApplicable: category.healthApplicable,
    earningKind: "EMOLUMENT",
    approvedExemptLimit: category.approvedExemptLimitMonthly,
    approvalReference: category.approvalReference,
    approvalEffectiveOn: category.effectiveFrom,
    approvalExpiresOn: category.effectiveTo,
    exemptionRequiresApproval: category.exemptionRequiresApproval,
    subjectToTravellingDispensationCeiling:
      category.subjectToTravellingDispensationCeiling,
    asOf: input.asOf,
    td4Category: category.td4Category,
  };
}

export type CashEarningLine = {
  kind: "BASIC" | "ALLOWANCE" | "BENEFIT" | "OTHER";
  split: AllowancePeriodSplit;
};

export type CashEarningsStatement = {
  basicSalary: number;
  taxableAllowances: number;
  nonTaxableAllowances: number;
  otherTaxableCash: number;
  taxableBenefits: number;
  grossCash: number;
  reimbursements: number;
  payeEmoluments: number;
  nisAssessable: number;
  healthEarnings: number;
  travelDispensation: number;
  warnings: string[];
};

/** Period totals. Annual figures are this statement times the period count, in cents. */
export function summariseCashEarnings(
  lines: CashEarningLine[],
): CashEarningsStatement {
  let basic = 0;
  let taxableAllowances = 0;
  let nonTaxableAllowances = 0;
  let otherTaxable = 0;
  let benefits = 0;
  let gross = 0;
  let reimbursements = 0;
  let paye = 0;
  let nis = 0;
  let health = 0;
  let travel = 0;
  const warnings: string[] = [];

  for (const line of lines) {
    const split = line.split;
    const cashCents = toCents(split.cash);
    if (line.kind === "BASIC") basic = addCents(basic, cashCents);
    if (line.kind === "ALLOWANCE") {
      taxableAllowances = addCents(taxableAllowances, toCents(split.payeTaxable));
      nonTaxableAllowances = addCents(
        nonTaxableAllowances,
        toCents(split.nonTaxable),
      );
    } else if (line.kind === "BENEFIT") {
      benefits = addCents(benefits, toCents(split.payeTaxable));
    } else if (line.kind !== "BASIC") {
      otherTaxable = addCents(otherTaxable, toCents(split.payeTaxable));
    }
    gross = addCents(gross, subCents(cashCents, toCents(split.reimbursement)));
    reimbursements = addCents(reimbursements, toCents(split.reimbursement));
    paye = addCents(paye, toCents(split.payeTaxable));
    nis = addCents(nis, toCents(split.nisAssessable));
    health = addCents(health, toCents(split.healthEarnings));
    travel = addCents(travel, toCents(split.travelDispensation));
    warnings.push(...split.warnings);
  }

  return {
    basicSalary: fromCents(basic),
    taxableAllowances: fromCents(taxableAllowances),
    nonTaxableAllowances: fromCents(nonTaxableAllowances),
    otherTaxableCash: fromCents(otherTaxable),
    taxableBenefits: fromCents(benefits),
    grossCash: fromCents(gross),
    reimbursements: fromCents(reimbursements),
    payeEmoluments: fromCents(paye),
    nisAssessable: fromCents(nis),
    healthEarnings: fromCents(health),
    travelDispensation: fromCents(travel),
    warnings,
  };
}

export function annualiseMonthly(amount: number, months = 12): number {
  return roundToCents(money(amount) * months);
}

export function taxableSplitAmount(
  allowance: {
    proratedAmount: number;
    isTaxable: boolean;
    treatment?: Omit<AllowancePeriodInput, "amount">;
  },
  basis: "paye" | "nis" | "health",
): number {
  if (!allowance.treatment) {
    return allowance.isTaxable ? money(allowance.proratedAmount) : 0;
  }
  const split = classifyAllowancePeriod({
    ...allowance.treatment,
    amount: allowance.proratedAmount,
  });
  if (basis === "nis") return split.nisAssessable;
  if (basis === "health") return split.healthEarnings;
  return split.payeTaxable;
}
