/**
 * Tax-year readiness (informational, never blocking).
 *
 * - Employees liable for PAYE (and every BOARD member, who are PAYE-only) are
 *   flagged when they have no tax profile / TD1 for the pay period's tax year.
 * - A pay period whose tax year has no PAYE configuration version starting in
 *   that year is flagged: the previous year's rates carry forward (schedules
 *   resolve as of the period end) until a new configuration is added.
 */

export type TaxYearProfileState = {
  /** A DRAFT/ACTIVE EmployeeTaxProfile row exists for the tax year. */
  hasProfile: boolean;
  td1Submitted: boolean;
};

/** Profile statuses that count as "on file" for the tax year. */
export const TAX_PROFILE_ON_FILE_STATUSES = ["ACTIVE", "DRAFT"] as const;

export function taxProfileApplies(input: {
  workforceCategory: string | null | undefined;
  exemptFromPaye: boolean;
}): boolean {
  return input.workforceCategory === "BOARD" || !input.exemptFromPaye;
}

export function taxYearProfileWarnings(input: {
  taxYear: number;
  workforceCategory: string | null | undefined;
  exemptFromPaye: boolean;
  profile: TaxYearProfileState | null;
}): string[] {
  if (!taxProfileApplies(input)) return [];
  if (!input.profile?.hasProfile) {
    return [
      `No ${input.taxYear} tax profile / TD1 on file. ${input.taxYear} PAYE is higher until a TD1 is recorded, because no personal allowance is given.`,
    ];
  }
  if (!input.profile.td1Submitted) {
    return [`${input.taxYear} tax profile has no TD1 recorded. PAYE is higher because no personal allowance is given.`];
  }
  return [];
}

export type PayeConfigVersionSummary = {
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
};

function yearOf(dateKey: string): number {
  return Number(dateKey.slice(0, 4));
}

/**
 * Warning when no active PAYE configuration version starts in `taxYear`.
 * `asOf` is the pay period end (YYYY-MM-DD) used to name the carried-forward
 * version.
 */
export function payeConfigTaxYearWarning(input: {
  taxYear: number;
  asOf: string;
  versions: PayeConfigVersionSummary[];
}): string | null {
  const active = input.versions.filter((version) => version.isActive);
  if (active.some((version) => yearOf(version.effectiveFrom) === input.taxYear)) {
    return null;
  }

  const inEffect = active
    .filter(
      (version) =>
        version.effectiveFrom <= input.asOf &&
        (version.effectiveTo == null || version.effectiveTo >= input.asOf),
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];

  if (!inEffect) {
    return `No PAYE configuration covers ${input.taxYear} — add a ${input.taxYear} PAYE configuration before calculating.`;
  }

  return `${yearOf(inEffect.effectiveFrom)} rates carry forward until a ${input.taxYear} PAYE configuration is added.`;
}
