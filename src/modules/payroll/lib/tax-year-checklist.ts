/**
 * Year-end checklist for the coming tax year (pure; tested).
 *
 * From October the readiness page looks ahead to next year; through March it
 * keeps checking the year that has just started. Outside that window there
 * is no checklist.
 */

export type RateTableStatus = {
  /** A rate version starts in the checklist year. */
  hasYear: boolean;
  /** Latest version on file before that year, to copy from (null = none). */
  copyFromId: string | null;
  /** Year of that latest version, for "2026 rates carry forward". */
  latestYear: number | null;
};

export type TaxProfileCounts = {
  /** Payees who need a tax profile (PAYE-liable staff and every Board member). */
  needing: number;
  /** …of whom have a profile for the year (draft or active). */
  withProfile: number;
  /** …of whom have a TD1 recorded on that profile. */
  withTd1: number;
};

export type TaxYearChecklist = {
  taxYear: number;
  paye: RateTableStatus;
  healthSurcharge: RateTableStatus;
  nis: { hasYear: boolean; latestYear: number | null };
  profiles: TaxProfileCounts;
  /** Everything for the year is in place. */
  complete: boolean;
};

/** The tax year to prepare for on `todayKey` (YYYY-MM-DD), or null. */
export function checklistTaxYear(todayKey: string): number | null {
  const year = Number(todayKey.slice(0, 4));
  const month = Number(todayKey.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  if (month >= 10) return year + 1;
  if (month <= 3) return year;
  return null;
}

/** Rate table status for `taxYear` from its versions (effectiveFrom keys). */
export function rateTableStatus(
  taxYear: number,
  versions: { id: string; effectiveFrom: string; isActive?: boolean }[],
): RateTableStatus {
  const active = versions.filter((v) => v.isActive !== false);
  const yearOf = (key: string) => Number(key.slice(0, 4));
  const hasYear = active.some((v) => yearOf(v.effectiveFrom) === taxYear);
  const before = active
    .filter((v) => yearOf(v.effectiveFrom) < taxYear)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  return {
    hasYear,
    copyFromId: before?.id ?? null,
    latestYear: before ? yearOf(before.effectiveFrom) : null,
  };
}

export function buildTaxYearChecklist(input: {
  taxYear: number;
  paye: RateTableStatus;
  healthSurcharge: RateTableStatus;
  nisYears: number[];
  profiles: TaxProfileCounts;
}): TaxYearChecklist {
  const nisHasYear = input.nisYears.includes(input.taxYear);
  const nisBefore = input.nisYears.filter((y) => y < input.taxYear);
  const nis = {
    hasYear: nisHasYear,
    latestYear: nisBefore.length > 0 ? Math.max(...nisBefore) : null,
  };
  const complete =
    input.paye.hasYear &&
    input.healthSurcharge.hasYear &&
    nis.hasYear &&
    input.profiles.withTd1 >= input.profiles.needing;
  return {
    taxYear: input.taxYear,
    paye: input.paye,
    healthSurcharge: input.healthSurcharge,
    nis,
    profiles: input.profiles,
    complete,
  };
}
