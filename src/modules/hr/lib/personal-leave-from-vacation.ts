/**
 * Pure personal-leave-from-vacation rules (no Prisma).
 *
 * When a contract leave year has personalDays set, PERSONAL requests for days
 * in that year also move the same quantity on the VACATION balance. Utilization
 * counts once (personalDeduction), never double.
 */

export type PersonalLeaveYearInput = {
  periodStart: Date;
  /** Inclusive UTC calendar end; null = open-ended forward. */
  periodEnd: Date | null;
  /**
   * Null = personal is a separate balance for this year (no vacation slice).
   * A set value (including 0) enables vacation-slice posting for chargeable
   * days that fall in the year.
   */
  personalDays: string | null;
};

export type PersonalLeaveChargeableDay = {
  leaveDate: Date;
  quantity: string;
};

export type PersonalLeaveSlicePlan = {
  /** Quantity moved on the PERSONAL leave balance (= requested for PERSONAL). */
  personalDeduction: string;
  /**
   * Quantity also moved on the VACATION balance.
   * null when slice posting does not apply.
   */
  vacationSliceQuantity: string | null;
  /** Utilization counted once (= personalDeduction), never double. */
  countedUtilization: string;
};

function asNumber(value: string): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid leave quantity: ${value}`);
  }

  return parsed;
}

function formatQuantity(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }

  return String(Number(value.toFixed(4)));
}

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/** Inclusive UTC date-in-range check for a contract leave year period. */
export function isUtcDateInLeaveYearPeriod(
  date: Date,
  periodStart: Date,
  periodEnd: Date | null,
): boolean {
  const day = startOfUtcDay(date).getTime();
  const start = startOfUtcDay(periodStart).getTime();

  if (day < start) {
    return false;
  }

  if (periodEnd == null) {
    return true;
  }

  return day <= startOfUtcDay(periodEnd).getTime();
}

/**
 * Available personal leave when vacation-slice posting applies is the lower of
 * remaining personal allowance and remaining vacation. Otherwise it is just
 * personal remaining.
 */
export function availablePersonalLeave(input: {
  personalRemaining: string;
  vacationRemaining: string;
  sliceApplies: boolean;
}): string {
  const personal = asNumber(input.personalRemaining);

  if (!input.sliceApplies) {
    return formatQuantity(personal);
  }

  return formatQuantity(
    Math.min(personal, asNumber(input.vacationRemaining)),
  );
}

/**
 * Plan PERSONAL leave deductions against personal and (optionally) vacation.
 *
 * - Non-PERSONAL categories: no vacation slice.
 * - Chargeable days in a year with personalDays == null (or no year row):
 *   personal only for those days.
 * - Days in a year with personalDays != null: contribute to vacationSliceQuantity.
 * - countedUtilization equals the personal deduction (requested days), once.
 * - mode (organisation leave rule): CONTRACT follows each year as above;
 *   ALWAYS takes every chargeable day off vacation; NEVER takes none;
 *   FIRST_MONTHS takes days before firstMonthsEnd (the first day after the
 *   contract's personal-leave months) off vacation, and no others.
 */
export function planPersonalLeaveFromVacation(input: {
  leaveTypeCategory: string | null | undefined;
  requestedQuantity: string;
  chargeableDays: PersonalLeaveChargeableDay[];
  leaveYears: PersonalLeaveYearInput[];
  mode?: "FIRST_MONTHS" | "CONTRACT" | "ALWAYS" | "NEVER";
  /** FIRST_MONTHS: first day after the personal-leave months. */
  firstMonthsEnd?: Date | null;
}): PersonalLeaveSlicePlan {
  const mode = input.mode ?? "CONTRACT";
  const requested = formatQuantity(asNumber(input.requestedQuantity));

  if (input.leaveTypeCategory !== "PERSONAL" || mode === "NEVER") {
    return {
      personalDeduction: requested,
      vacationSliceQuantity: null,
      countedUtilization: requested,
    };
  }

  let sliceTotal = 0;

  for (const day of input.chargeableDays) {
    const qty = asNumber(day.quantity);

    if (qty <= 0) {
      continue;
    }

    if (mode === "ALWAYS") {
      sliceTotal += qty;
      continue;
    }

    if (mode === "FIRST_MONTHS") {
      if (
        input.firstMonthsEnd &&
        startOfUtcDay(day.leaveDate).getTime() < startOfUtcDay(input.firstMonthsEnd).getTime()
      ) {
        sliceTotal += qty;
      }
      continue;
    }

    const year = input.leaveYears.find((candidate) =>
      isUtcDateInLeaveYearPeriod(
        day.leaveDate,
        candidate.periodStart,
        candidate.periodEnd,
      ),
    );

    if (!year || year.personalDays == null) {
      continue;
    }

    sliceTotal += qty;
  }

  if (sliceTotal <= 0) {
    return {
      personalDeduction: requested,
      vacationSliceQuantity: null,
      countedUtilization: requested,
    };
  }

  return {
    personalDeduction: requested,
    vacationSliceQuantity: formatQuantity(sliceTotal),
    countedUtilization: requested,
  };
}

/**
 * Pure remaining-balance simulation after posting a personal (+ optional
 * vacation slice) deduction. Does not touch the ledger.
 */
export function applyPersonalLeaveSliceToRemainings(input: {
  personalRemaining: string;
  vacationRemaining: string;
  personalDeduction: string;
  vacationSliceQuantity: string | null;
}): {
  personalRemaining: string;
  vacationRemaining: string;
  countedUtilization: string;
} {
  const personalDeduction = asNumber(input.personalDeduction);
  const slice = input.vacationSliceQuantity
    ? asNumber(input.vacationSliceQuantity)
    : 0;

  return {
    personalRemaining: formatQuantity(
      asNumber(input.personalRemaining) - personalDeduction,
    ),
    vacationRemaining: formatQuantity(
      asNumber(input.vacationRemaining) - slice,
    ),
    countedUtilization: formatQuantity(personalDeduction),
  };
}

/**
 * Reject when the vacation slice exceeds min(personal, vacation) remaining.
 */
export function assertPersonalLeaveSliceFits(input: {
  personalRemaining: string;
  vacationRemaining: string;
  vacationSliceQuantity: string;
}): void {
  const available = availablePersonalLeave({
    personalRemaining: input.personalRemaining,
    vacationRemaining: input.vacationRemaining,
    sliceApplies: true,
  });

  if (asNumber(input.vacationSliceQuantity) > asNumber(available)) {
    throw new Error(
      `The requested personal leave exceeds the available allowance of ${available} day(s) (limited by the lower of personal and vacation remaining).`,
    );
  }
}
