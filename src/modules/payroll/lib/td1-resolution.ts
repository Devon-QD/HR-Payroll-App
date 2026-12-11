/**
 * Annual TD1 used by PAYE.
 *
 * Deductions reduce chargeable income. Tax credits reduce tax after the
 * bands. A declared total is the whole deduction; standard amounts are not
 * added on top of it. The combined contribution cap applies only to
 * allowable NIS + approved pension + approved deferred annuity + other
 * qualifying contributions. Personal allowance, tertiary education, first-home
 * acquisition, and alimony are not put through that cap.
 *
 * Statutory amounts come from the effective-dated PAYE configuration passed
 * in. This module does not embed a year's rates.
 */

import { roundToCents, toCents } from "@/src/modules/payroll/lib/money";
import type { PayeTaxConfigInput } from "@/src/modules/payroll/lib/paye-contribution";

export type Td1TaxMode = "STANDARD_TD1" | "CUSTOM_TD1" | "STATUTORY_DEFAULT";

export type Td1DeclarationStatus =
  | "NOT_SUBMITTED"
  | "INCOMPLETE"
  | "SUBMITTED"
  | "APPROVED"
  | "EXPIRED"
  | "SUPERSEDED";

export const TD1_NOT_SUBMITTED_LINE =
  "TD1 not submitted · Statutory withholding";

export const TD1_TAX_EXEMPT_LINE = "Tax exempt";

export type Td1StatutoryLimits = {
  personalAllowanceAnnual: number;
  /** Fraction, e.g. 0.70 from PayeTaxConfig.nisDeductiblePortion. */
  nisDeductiblePortion: number;
  /** Cap for NIS portion + pension + annuity + other qualifying contributions. */
  qualifyingContributionCapAnnual: number;
  /** Null: no extra cap is configured; a BIR-approved claim is used as entered. */
  tertiaryEducationCapAnnual?: number | null;
  firstHomeAllowanceAnnual?: number | null;
};

export type Td1ClaimInput = {
  mode: Td1TaxMode;
  status: Td1DeclarationStatus;
  payeExempt?: boolean;
  /**
   * Section 18(a) resident, or 18(b) non-resident pension income.
   * Null/undefined is not treated as eligible.
   */
  personalAllowanceEligible?: boolean | null;
  personalAllowanceClaimed?: boolean;
  nisClaimed?: boolean;
  /** Projected annual employee NIS (actual + remaining weeks). Not the 70%. */
  projectedEmployeeNisAnnual?: number;
  /** Company group pension. Does not require separate BIR approval. */
  groupPensionAnnual?: number;
  useDeclaredTotal?: boolean;
  declaredTotalAnnual?: number | null;
  customPersonalAllowance?: number | null;
  /** Entered allowable NIS. Capped at projected NIS × the statutory portion. */
  customAllowableNis?: number | null;
  pensionAnnual?: number | null;
  annuityAnnual?: number | null;
  homeAcquisitionAnnual?: number | null;
  tertiaryEducationAnnual?: number | null;
  alimonyAnnual?: number | null;
  otherQualifyingAnnual?: number | null;
  otherSeparateAnnual?: number | null;
  taxCreditsAnnual?: number | null;
  /**
   * Emoluments from another source at the same time, without a BIR direction.
   * The full allowance is not applied at this employer until the declaration
   * is approved.
   */
  multipleCurrentIncomeSources?: boolean;
};

export type Td1Resolution = {
  mode: Td1TaxMode;
  status: Td1DeclarationStatus;
  payeExempt: boolean;
  /** True when this result was subtracted in the PAYE chargeable-income step. */
  declarationApplied: boolean;
  personalAllowance: number;
  projectedEmployeeNisAnnual: number;
  allowableNis: number;
  qualifyingContributionsApplied: number;
  separateDeductionsApplied: number;
  /** Annual TD1 minus personal allowance minus allowable NIS. */
  otherEligibleDeductions: number;
  /** Figure used to reduce chargeable income, and shown on the payslip. */
  annualDeductionsApplied: number;
  taxCreditsApplied: number;
  /** Exact payslip secondary line, or null when nothing should be printed. */
  disclosure: string | null;
  warnings: string[];
  methodology: string;
};

export type Td1ProfileSource = {
  td1TaxMode?: Td1TaxMode | null;
  td1DeclarationStatus?: Td1DeclarationStatus | null;
  td1Submitted?: boolean;
  td1ApprovedByIrd?: boolean;
  personalAllowance?: number | null;
  personalAllowanceEligible?: boolean | null;
  td1PersonalAllowanceClaimed?: boolean;
  td1NisClaimed?: boolean;
  td1GroupPensionAnnual?: number | null;
  td1UseDeclaredTotal?: boolean;
  td1DeclaredTotalAnnual?: number | null;
  td1AllowableNisAnnual?: number | null;
  td1PensionAnnual?: number | null;
  td1AnnuityAnnual?: number | null;
  td1HomeAcquisitionAnnual?: number | null;
  td1TertiaryEducationAnnual?: number | null;
  td1AlimonyAnnual?: number | null;
  td1OtherQualifyingAnnual?: number | null;
  td1OtherSeparateAnnual?: number | null;
  td1TaxCreditsAnnual?: number | null;
  /** Legacy single bucket, used only when the split columns are empty. */
  td1OtherApprovedAnnual?: number | null;
  otherEmolumentIncomeStatus?: string | null;
  birDirectionPresent?: boolean;
  payeExempt?: boolean;
};

const MODES: readonly Td1TaxMode[] = [
  "STANDARD_TD1",
  "CUSTOM_TD1",
  "STATUTORY_DEFAULT",
];

const STATUSES: readonly Td1DeclarationStatus[] = [
  "NOT_SUBMITTED",
  "INCOMPLETE",
  "SUBMITTED",
  "APPROVED",
  "EXPIRED",
  "SUPERSEDED",
];

function money(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) {
    return 0;
  }
  return roundToCents(Math.max(0, value));
}

function formatTtdAmount(amount: number): string {
  const cents = Math.abs(toCents(amount));
  const whole = Math.trunc(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${grouped}.${fraction}`;
}

export function annualTd1DeductionsLine(amount: number): string {
  return `Annual TD1 deductions: TTD ${formatTtdAmount(amount)}`;
}

export function limitsFromPayeConfig(
  config: PayeTaxConfigInput,
): Td1StatutoryLimits {
  return {
    personalAllowanceAnnual: money(config.personalAllowanceAnnual),
    nisDeductiblePortion: Math.max(
      0,
      Math.min(1, config.nisDeductiblePortion),
    ),
    qualifyingContributionCapAnnual: money(config.approvedDeductionCapAnnual),
    tertiaryEducationCapAnnual: config.tertiaryEducationCapAnnual ?? null,
    firstHomeAllowanceAnnual: config.firstHomeAllowanceAnnual ?? null,
  };
}

function capAmount(amount: number, cap: number | null | undefined): number {
  const value = money(amount);
  if (cap == null || !Number.isFinite(cap)) {
    return value;
  }
  return roundToCents(Math.min(value, Math.max(0, cap)));
}

function inForce(status: Td1DeclarationStatus): boolean {
  return status === "SUBMITTED" || status === "APPROVED";
}

function emptyResolution(
  input: Td1ClaimInput,
  extras: Partial<Td1Resolution> & Pick<Td1Resolution, "methodology" | "disclosure">,
): Td1Resolution {
  return {
    mode: input.mode,
    status: input.status,
    payeExempt: input.payeExempt === true,
    declarationApplied: false,
    personalAllowance: 0,
    projectedEmployeeNisAnnual: money(input.projectedEmployeeNisAnnual),
    allowableNis: 0,
    qualifyingContributionsApplied: 0,
    separateDeductionsApplied: 0,
    otherEligibleDeductions: 0,
    annualDeductionsApplied: 0,
    taxCreditsApplied: 0,
    warnings: [],
    ...extras,
  };
}

/**
 * Map a stored tax profile onto a claim. Explicit mode/status win. Older rows
 * that only have the submitted flag are interpreted the same way as the
 * migration: a recorded declaration is required before any relief is applied.
 */
export function td1ClaimFromProfile(
  profile: Td1ProfileSource | null | undefined,
): Td1ClaimInput {
  if (profile == null) {
    return {
      mode: "STATUTORY_DEFAULT",
      status: "NOT_SUBMITTED",
      personalAllowanceEligible: false,
      payeExempt: false,
    };
  }

  const legacyOther = money(profile.td1OtherApprovedAnnual);
  const splitOther =
    money(profile.td1PensionAnnual) +
    money(profile.td1AnnuityAnnual) +
    money(profile.td1OtherQualifyingAnnual) +
    money(profile.td1GroupPensionAnnual);

  let mode = profile.td1TaxMode ?? null;
  if (mode == null || !MODES.includes(mode)) {
    const hasCustom =
      profile.personalAllowance != null ||
      legacyOther > 0 ||
      splitOther > 0 ||
      profile.td1ApprovedByIrd === true ||
      profile.td1UseDeclaredTotal === true;
    if (profile.td1Submitted || profile.td1ApprovedByIrd || hasCustom) {
      mode = hasCustom ? "CUSTOM_TD1" : "STANDARD_TD1";
    } else {
      mode = "STATUTORY_DEFAULT";
    }
  }

  let status = profile.td1DeclarationStatus ?? null;
  if (status == null || !STATUSES.includes(status)) {
    if (profile.td1ApprovedByIrd) {
      status = "APPROVED";
    } else if (profile.td1Submitted || mode !== "STATUTORY_DEFAULT") {
      status = profile.td1Submitted ? "SUBMITTED" : "INCOMPLETE";
    } else {
      status = "NOT_SUBMITTED";
    }
  }

  const otherQualifying =
    profile.td1OtherQualifyingAnnual != null ||
    profile.td1PensionAnnual != null ||
    profile.td1GroupPensionAnnual != null
      ? money(profile.td1OtherQualifyingAnnual)
      : legacyOther;

  return {
    mode,
    status,
    payeExempt: profile.payeExempt === true,
    personalAllowanceEligible: profile.personalAllowanceEligible ?? null,
    personalAllowanceClaimed:
      profile.td1PersonalAllowanceClaimed ??
      (mode !== "STATUTORY_DEFAULT" && status !== "NOT_SUBMITTED"),
    nisClaimed:
      profile.td1NisClaimed ??
      (mode !== "STATUTORY_DEFAULT" && status !== "NOT_SUBMITTED"),
    groupPensionAnnual: money(profile.td1GroupPensionAnnual),
    useDeclaredTotal: profile.td1UseDeclaredTotal === true,
    declaredTotalAnnual: profile.td1DeclaredTotalAnnual ?? null,
    customPersonalAllowance: profile.personalAllowance ?? null,
    customAllowableNis: profile.td1AllowableNisAnnual ?? null,
    pensionAnnual: profile.td1PensionAnnual ?? null,
    annuityAnnual: profile.td1AnnuityAnnual ?? null,
    homeAcquisitionAnnual: profile.td1HomeAcquisitionAnnual ?? null,
    tertiaryEducationAnnual: profile.td1TertiaryEducationAnnual ?? null,
    alimonyAnnual: profile.td1AlimonyAnnual ?? null,
    otherQualifyingAnnual: otherQualifying,
    otherSeparateAnnual: profile.td1OtherSeparateAnnual ?? null,
    taxCreditsAnnual: profile.td1TaxCreditsAnnual ?? null,
    multipleCurrentIncomeSources:
      profile.otherEmolumentIncomeStatus === "HAS_OTHER_EMOLUMENTS" &&
      profile.birDirectionPresent !== true,
  };
}

export function resolveAnnualTd1(input: {
  claim: Td1ClaimInput;
  limits: Td1StatutoryLimits;
}): Td1Resolution {
  const { claim, limits } = input;
  const warnings: string[] = [];
  const projectedNis = money(claim.projectedEmployeeNisAnnual);
  const portion = Math.max(0, Math.min(1, limits.nisDeductiblePortion));
  const nisCeiling = roundToCents(projectedNis * portion);

  if (claim.payeExempt) {
    return emptyResolution(claim, {
      projectedEmployeeNisAnnual: projectedNis,
      disclosure: TD1_TAX_EXEMPT_LINE,
      methodology: "PAYE_EXEMPT",
    });
  }

  const blockedMultiple =
    claim.multipleCurrentIncomeSources === true && claim.status !== "APPROVED";
  if (blockedMultiple) {
    warnings.push(
      "Emoluments from more than one source need a BIR-approved TD1 or direction before allowances are applied at this employer.",
    );
  }

  const applicable = inForce(claim.status) && !blockedMultiple;
  if (!applicable || claim.mode === "STATUTORY_DEFAULT") {
    if (claim.mode !== "STATUTORY_DEFAULT" && !inForce(claim.status)) {
      warnings.push(
        "TD1 is not an in-force declaration. Undeclared relief was not applied.",
      );
    }
    if (
      (claim.mode === "STANDARD_TD1" || claim.mode === "CUSTOM_TD1") &&
      claim.status === "NOT_SUBMITTED"
    ) {
      warnings.push("TD1 mode is set but no declaration is on file.");
    }
    return emptyResolution(claim, {
      projectedEmployeeNisAnnual: projectedNis,
      disclosure: TD1_NOT_SUBMITTED_LINE,
      warnings,
      methodology: "STATUTORY_WITHHOLDING_NO_TD1",
    });
  }

  const birApproved = claim.status === "APPROVED";
  const personalCeiling = money(limits.personalAllowanceAnnual);

  if (claim.mode === "CUSTOM_TD1" && claim.useDeclaredTotal) {
    const annual = money(claim.declaredTotalAnnual);
    const credits = birApproved ? money(claim.taxCreditsAnnual) : 0;
    if (!birApproved && money(claim.taxCreditsAnnual) > 0) {
      warnings.push(
        "Tax credits were not applied because the TD1 is not BIR-approved.",
      );
    }
    if (
      money(claim.groupPensionAnnual) > 0 ||
      money(claim.pensionAnnual) > 0 ||
      money(claim.customPersonalAllowance) > 0
    ) {
      warnings.push(
        "A declared TD1 total is the full deduction. Component amounts were not added on top.",
      );
    }
    return {
      mode: claim.mode,
      status: claim.status,
      payeExempt: false,
      declarationApplied: true,
      personalAllowance: 0,
      projectedEmployeeNisAnnual: projectedNis,
      allowableNis: 0,
      qualifyingContributionsApplied: 0,
      separateDeductionsApplied: 0,
      otherEligibleDeductions: 0,
      annualDeductionsApplied: annual,
      taxCreditsApplied: credits,
      disclosure: annualTd1DeductionsLine(annual),
      warnings,
      methodology: "CUSTOM_TD1_DECLARED_TOTAL",
    };
  }

  let personal = 0;
  if (claim.mode === "STANDARD_TD1") {
    if (claim.personalAllowanceClaimed) {
      if (claim.personalAllowanceEligible === true) {
        personal = personalCeiling;
      } else {
        warnings.push(
          "Personal allowance was claimed but eligibility is not recorded, so it was not applied.",
        );
      }
    }
  } else if (claim.personalAllowanceClaimed || claim.customPersonalAllowance != null) {
    if (claim.personalAllowanceEligible !== true) {
      warnings.push(
        "Personal allowance was not applied because residency or pension eligibility is not recorded.",
      );
    } else {
      const entered =
        claim.customPersonalAllowance != null
          ? money(claim.customPersonalAllowance)
          : personalCeiling;
      personal = roundToCents(Math.min(entered, personalCeiling));
      if (entered > personalCeiling) {
        warnings.push(
          "Personal allowance was limited to the statutory amount in effect for this period.",
        );
      }
    }
  }

  let allowableNis = 0;
  if (claim.mode === "STANDARD_TD1") {
    if (claim.nisClaimed) {
      allowableNis = nisCeiling;
    }
  } else if (claim.nisClaimed || claim.customAllowableNis != null) {
    const entered =
      claim.customAllowableNis != null
        ? money(claim.customAllowableNis)
        : nisCeiling;
    allowableNis = roundToCents(Math.min(entered, nisCeiling));
    if (entered > nisCeiling) {
      warnings.push(
        "Allowable NIS was limited to the statutory portion of projected employee NIS.",
      );
    }
  }

  const pension =
    claim.mode === "STANDARD_TD1"
      ? money(claim.groupPensionAnnual)
      : money(claim.pensionAnnual) + money(claim.groupPensionAnnual);
  const otherQualifying =
    claim.mode === "CUSTOM_TD1" ? money(claim.otherQualifyingAnnual) : 0;

  let annuity = 0;
  let home = 0;
  let tertiary = 0;
  let alimony = 0;
  let otherSeparate = 0;
  let credits = 0;

  if (claim.mode === "CUSTOM_TD1") {
    const gated = (amount: number | null | undefined, label: string): number => {
      const value = money(amount);
      if (value <= 0) {
        return 0;
      }
      if (!birApproved) {
        warnings.push(
          `${label} was not applied because the TD1 is not BIR-approved.`,
        );
        return 0;
      }
      return value;
    };
    annuity = gated(claim.annuityAnnual, "Approved deferred annuity");
    home = capAmount(
      gated(claim.homeAcquisitionAnnual, "First-time home acquisition"),
      limits.firstHomeAllowanceAnnual,
    );
    tertiary = capAmount(
      gated(claim.tertiaryEducationAnnual, "Tertiary education"),
      limits.tertiaryEducationCapAnnual,
    );
    alimony = gated(claim.alimonyAnnual, "Alimony or maintenance");
    otherSeparate = gated(
      claim.otherSeparateAnnual,
      "Other separate deductions",
    );
    credits = gated(claim.taxCreditsAnnual, "Tax credits");
  }

  const qualifyingGross = roundToCents(
    allowableNis + pension + annuity + otherQualifying,
  );
  const qualifyingApplied = roundToCents(
    Math.min(qualifyingGross, money(limits.qualifyingContributionCapAnnual)),
  );
  if (qualifyingGross > qualifyingApplied) {
    warnings.push(
      "Qualifying contributions were limited to the combined statutory cap. Personal allowance and separate approved deductions were not included in that cap.",
    );
  }

  const separate = roundToCents(home + tertiary + alimony + otherSeparate);
  const annual = roundToCents(personal + qualifyingApplied + separate);
  const otherEligible = roundToCents(
    Math.max(0, annual - personal - allowableNis),
  );

  return {
    mode: claim.mode,
    status: claim.status,
    payeExempt: false,
    declarationApplied: true,
    personalAllowance: personal,
    projectedEmployeeNisAnnual: projectedNis,
    allowableNis,
    qualifyingContributionsApplied: qualifyingApplied,
    separateDeductionsApplied: separate,
    otherEligibleDeductions: otherEligible,
    annualDeductionsApplied: annual,
    taxCreditsApplied: credits,
    disclosure: annualTd1DeductionsLine(annual),
    warnings,
    methodology:
      claim.mode === "STANDARD_TD1"
        ? "STANDARD_TD1"
        : "CUSTOM_TD1_COMPONENTS",
  };
}

/** Monthly equivalent for the employee tax screen only. Not a payslip deduction. */
export function td1MonthlyEquivalent(annualDeductions: number): number {
  return roundToCents(money(annualDeductions) / 12);
}
