/**
 * Pure helpers for contract anniversary leave years.
 * No Prisma imports — safe for client forms and unit tests.
 */

export type ContractLeaveYearPeriod = {
  yearIndex: number;
  periodStart: Date;
  periodEnd: Date | null;
};

export type ContractLeaveYearEntitlement = {
  yearIndex: number;
  periodStart: Date;
  periodEnd: Date | null;
  vacationDays: number | null;
  personalDays: number | null;
  additionalVacationDays: number | null;
  sickDays: number | null;
};

export type ContractLeaveYearEdit = {
  yearIndex: number;
  vacationDays?: number | null;
  personalDays?: number | null;
  additionalVacationDays?: number | null;
  sickDays?: number | null;
};

export type ChargeableDay = {
  /** ISO calendar date YYYY-MM-DD (UTC). */
  date: string;
  quantity: number;
};

export type ChargeableDaysByYear = {
  yearIndex: number;
  quantity: number;
};

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function addUtcYears(value: Date, years: number): Date {
  const day = startOfUtcDay(value);
  return new Date(
    Date.UTC(day.getUTCFullYear() + years, day.getUTCMonth(), day.getUTCDate()),
  );
}

function dayBeforeUtc(value: Date): Date {
  const day = startOfUtcDay(value);
  return new Date(day.getTime() - 24 * 60 * 60 * 1000);
}

function parseIsoDateUtc(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

function toIsoDateUtc(value: Date): string {
  return startOfUtcDay(value).toISOString().slice(0, 10);
}

/**
 * Split a contract into anniversary years (UTC).
 * Example: 2026-04-01 through 2029-03-31 → three years ending on each
 * day-before-anniversary, with the last year ending on the contract end.
 *
 * Open-ended (no end date): a single year index 1 with periodEnd null.
 */
export function splitContractIntoLeaveYears(
  startDate: Date,
  endDate: Date | null | undefined,
): ContractLeaveYearPeriod[] {
  const periodStart = startOfUtcDay(startDate);

  if (endDate == null) {
    return [
      {
        yearIndex: 1,
        periodStart,
        periodEnd: null,
      },
    ];
  }

  const contractEnd = startOfUtcDay(endDate);

  if (contractEnd.getTime() < periodStart.getTime()) {
    return [
      {
        yearIndex: 1,
        periodStart,
        periodEnd: contractEnd,
      },
    ];
  }

  const years: ContractLeaveYearPeriod[] = [];
  let yearIndex = 1;
  let yearStart = periodStart;

  while (true) {
    const nextAnniversary = addUtcYears(periodStart, yearIndex);
    const candidateEnd = dayBeforeUtc(nextAnniversary);

    if (candidateEnd.getTime() >= contractEnd.getTime()) {
      years.push({
        yearIndex,
        periodStart: yearStart,
        periodEnd: contractEnd,
      });
      break;
    }

    years.push({
      yearIndex,
      periodStart: yearStart,
      periodEnd: candidateEnd,
    });
    yearStart = nextAnniversary;
    yearIndex += 1;
  }

  return years;
}

/**
 * Replace only the matching yearIndex. Other years keep their stored days.
 */
export function applyContractLeaveYearEdit(
  years: ContractLeaveYearEntitlement[],
  edit: ContractLeaveYearEdit,
): ContractLeaveYearEntitlement[] {
  return years.map((year) => {
    if (year.yearIndex !== edit.yearIndex) {
      return { ...year };
    }

    return {
      ...year,
      vacationDays:
        edit.vacationDays !== undefined ? edit.vacationDays : year.vacationDays,
      personalDays:
        edit.personalDays !== undefined ? edit.personalDays : year.personalDays,
      additionalVacationDays:
        edit.additionalVacationDays !== undefined
          ? edit.additionalVacationDays
          : year.additionalVacationDays,
      sickDays: edit.sickDays !== undefined ? edit.sickDays : year.sickDays,
    };
  });
}

function dateInInclusivePeriod(
  day: Date,
  periodStart: Date,
  periodEnd: Date | null,
): boolean {
  const t = startOfUtcDay(day).getTime();
  const start = startOfUtcDay(periodStart).getTime();

  if (t < start) {
    return false;
  }

  if (periodEnd == null) {
    return true;
  }

  return t <= startOfUtcDay(periodEnd).getTime();
}

/**
 * Assign chargeable quantity to the year whose inclusive period contains the date.
 * A span across two contract years returns two buckets. Quantity 0 is ignored.
 */
export function splitChargeableDaysByContractYear(
  days: ChargeableDay[],
  yearPeriods: ContractLeaveYearPeriod[],
): ChargeableDaysByYear[] {
  const totals = new Map<number, number>();

  for (const day of days) {
    if (!Number.isFinite(day.quantity) || day.quantity === 0) {
      continue;
    }

    const date = parseIsoDateUtc(day.date);
    if (!date) {
      continue;
    }

    const match = yearPeriods.find((period) =>
      dateInInclusivePeriod(date, period.periodStart, period.periodEnd),
    );

    if (!match) {
      continue;
    }

    totals.set(
      match.yearIndex,
      (totals.get(match.yearIndex) ?? 0) + day.quantity,
    );
  }

  return [...totals.entries()]
    .sort(([a], [b]) => a - b)
    .map(([yearIndex, quantity]) => ({ yearIndex, quantity }));
}

/**
 * Form-only suggestion: when vacation is a positive number and personal is blank,
 * suggest "5". Never treat 5 as a stored default — caller must not write it unless typed.
 */
export function suggestedPersonalAllowanceForForm(
  vacationDaysInput: string | number | null | undefined,
  personalDaysInput: string | number | null | undefined,
): string | null {
  const personalBlank =
    personalDaysInput == null ||
    (typeof personalDaysInput === "string" && personalDaysInput.trim() === "");

  if (!personalBlank) {
    return null;
  }

  if (vacationDaysInput == null) {
    return null;
  }

  const vacation =
    typeof vacationDaysInput === "number"
      ? vacationDaysInput
      : Number(String(vacationDaysInput).trim());

  if (!Number.isFinite(vacation) || vacation <= 0) {
    return null;
  }

  return "5";
}

/**
 * Milestone helper: if completed whole years from hireDate to yearStart is
 * >= afterCompletedYears, return additionalDays; else 0. Missing/invalid → null.
 */
export function suggestAdditionalVacationDays(input: {
  hireDate: Date | string | null | undefined;
  yearStart: Date | string | null | undefined;
  afterCompletedYears: number | null | undefined;
  additionalDays: number | null | undefined;
}): number | null {
  const { afterCompletedYears, additionalDays } = input;

  if (
    afterCompletedYears == null ||
    additionalDays == null ||
    !Number.isFinite(afterCompletedYears) ||
    !Number.isFinite(additionalDays) ||
    afterCompletedYears < 0
  ) {
    return null;
  }

  const hire =
    typeof input.hireDate === "string"
      ? parseIsoDateUtc(input.hireDate) ??
        (Number.isNaN(Date.parse(input.hireDate))
          ? null
          : startOfUtcDay(new Date(input.hireDate)))
      : input.hireDate
        ? startOfUtcDay(input.hireDate)
        : null;

  const yearStart =
    typeof input.yearStart === "string"
      ? parseIsoDateUtc(input.yearStart) ??
        (Number.isNaN(Date.parse(input.yearStart))
          ? null
          : startOfUtcDay(new Date(input.yearStart)))
      : input.yearStart
        ? startOfUtcDay(input.yearStart)
        : null;

  if (!hire || !yearStart) {
    return null;
  }

  let completedYears =
    yearStart.getUTCFullYear() -
    hire.getUTCFullYear() -
    (yearStart.getUTCMonth() < hire.getUTCMonth() ||
    (yearStart.getUTCMonth() === hire.getUTCMonth() &&
      yearStart.getUTCDate() < hire.getUTCDate())
      ? 1
      : 0);

  completedYears = Math.max(0, completedYears);

  return completedYears >= afterCompletedYears ? additionalDays : 0;
}

type YearRowForSum = {
  vacationDays?: number | null;
  personalDays?: number | null;
  additionalVacationDays?: number | null;
  sickDays?: number | null;
};

/**
 * Sum (vacationDays ?? 0) + (additionalVacationDays ?? 0) across rows that have
 * either field set. Null if no such row (caller keeps whole-contract override).
 */
export function summedVacationEntitlementFromYearRows(
  rows: YearRowForSum[],
): number | null {
  let sum = 0;
  let any = false;

  for (const row of rows) {
    if (row.vacationDays == null && row.additionalVacationDays == null) {
      continue;
    }
    any = true;
    sum += (row.vacationDays ?? 0) + (row.additionalVacationDays ?? 0);
  }

  return any ? sum : null;
}

/** Sum sickDays across rows that have sickDays set. Null if none. */
export function summedSickEntitlementFromYearRows(
  rows: YearRowForSum[],
): number | null {
  let sum = 0;
  let any = false;

  for (const row of rows) {
    if (row.sickDays == null) {
      continue;
    }
    any = true;
    sum += row.sickDays;
  }

  return any ? sum : null;
}

/** Sum personalDays across rows that have personalDays set. Null if none. */
export function summedPersonalEntitlementFromYearRows(
  rows: YearRowForSum[],
): number | null {
  let sum = 0;
  let any = false;

  for (const row of rows) {
    if (row.personalDays == null) {
      continue;
    }
    any = true;
    sum += row.personalDays;
  }

  return any ? sum : null;
}

/** Alias used by callers that want all three sums together. */
export function summedEntitlementFromYearRows(rows: YearRowForSum[]): {
  vacation: number | null;
  sick: number | null;
  personal: number | null;
} {
  return {
    vacation: summedVacationEntitlementFromYearRows(rows),
    sick: summedSickEntitlementFromYearRows(rows),
    personal: summedPersonalEntitlementFromYearRows(rows),
  };
}

export function formatContractLeaveYearPeriodLabel(
  periodStart: Date,
  periodEnd: Date | null,
): string {
  const start = toIsoDateUtc(periodStart);
  if (periodEnd == null) {
    return `${start} → open-ended`;
  }
  return `${start} → ${toIsoDateUtc(periodEnd)}`;
}
