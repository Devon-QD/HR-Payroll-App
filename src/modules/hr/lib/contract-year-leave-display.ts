/**
 * Display-only contract-year leave figures.
 *
 * Balance rows are still whole-contract; this module derives the current year's
 * grant, usage, and remaining so the My Leave UI does not show multi-year totals.
 */

export type ContractYearEntitlementRow = {
  yearIndex: number;
  periodStart: string;
  periodEnd: string | null;
  vacationDays: string | null;
  personalDays: string | null;
  additionalVacationDays: string | null;
  sickDays: string | null;
};

export type ContractYearLeaveUsageEvent = {
  leaveTypeCategory: string;
  leaveTypeCode: string;
  /** ISO calendar date YYYY-MM-DD (UTC). */
  startDate: string;
  quantity: number;
  /** Extra vacation deduction from a PERSONAL slice request. */
  vacationSliceQuantity?: number | null;
  bucket: "reserved" | "taken";
};

export type ContractYearLeaveDisplay = {
  /** This year's configured grant (vacation includes additional). */
  yearGrant: number | null;
  additionalDays: number | null;
  /**
   * Vacation only: unused grant from earlier years of the same contract.
   * Always 0 for sick (and personal allowance).
   */
  rolledOverFromPriorYears: number;
  reservedInYear: number;
  takenInYear: number;
  /** yearGrant + rollover − reserved − taken (floor at 0). */
  remainingInYear: number | null;
  /**
   * True when year rows do not define a grant for this type — caller should
   * fall back to the whole-contract balance row.
   */
  usedWholeContractBalanceFallback: boolean;
};

function parseDays(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function startOfUtcDayFromIso(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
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

function dateInPeriod(
  isoDate: string,
  periodStart: string,
  periodEnd: string | null,
): boolean {
  const day = startOfUtcDayFromIso(isoDate);
  const start = startOfUtcDayFromIso(periodStart);
  if (!day || !start) {
    return false;
  }

  if (day.getTime() < start.getTime()) {
    return false;
  }

  if (!periodEnd) {
    return true;
  }

  const end = startOfUtcDayFromIso(periodEnd);
  if (!end) {
    return false;
  }

  return day.getTime() <= end.getTime();
}

function matchesLeaveType(
  event: ContractYearLeaveUsageEvent,
  category: string,
  code: string,
): boolean {
  const eventCategory = event.leaveTypeCategory.toUpperCase();
  const eventCode = event.leaveTypeCode.toUpperCase();
  const wantCategory = category.toUpperCase();
  const wantCode = code.toUpperCase();

  if (wantCategory === "VACATION" || wantCode === "VAC") {
    return eventCategory === "VACATION" || eventCode === "VAC";
  }

  if (wantCategory === "SICK" || wantCode === "SICK") {
    return eventCategory === "SICK" || eventCode === "SICK";
  }

  if (
    wantCategory === "PERSONAL" ||
    wantCode === "PERSONAL" ||
    wantCode === "PERS"
  ) {
    return (
      eventCategory === "PERSONAL" ||
      eventCode === "PERSONAL" ||
      eventCode === "PERS"
    );
  }

  return eventCategory === wantCategory || eventCode === wantCode;
}

function yearGrantForType(
  year: ContractYearEntitlementRow,
  category: string,
  code: string,
): { grant: number | null; additional: number | null } {
  const upperCategory = category.toUpperCase();
  const upperCode = code.toUpperCase();

  if (upperCategory === "VACATION" || upperCode === "VAC") {
    const grant = parseDays(year.vacationDays);
    const additional = parseDays(year.additionalVacationDays);
    if (grant == null && additional == null) {
      return { grant: null, additional: null };
    }
    return {
      grant: (grant ?? 0) + (additional != null && additional > 0 ? additional : 0),
      additional: additional != null && additional > 0 ? additional : null,
    };
  }

  if (upperCategory === "SICK" || upperCode === "SICK") {
    return { grant: parseDays(year.sickDays), additional: null };
  }

  if (
    upperCategory === "PERSONAL" ||
    upperCode === "PERSONAL" ||
    upperCode === "PERS"
  ) {
    return { grant: parseDays(year.personalDays), additional: null };
  }

  return { grant: null, additional: null };
}

function usageInPeriod(
  events: ContractYearLeaveUsageEvent[],
  category: string,
  code: string,
  periodStart: string,
  periodEnd: string | null,
): { reserved: number; taken: number } {
  let reserved = 0;
  let taken = 0;

  for (const event of events) {
    if (!matchesLeaveType(event, category, code)) {
      continue;
    }
    if (!dateInPeriod(event.startDate, periodStart, periodEnd)) {
      continue;
    }
    if (!Number.isFinite(event.quantity) || event.quantity <= 0) {
      continue;
    }

    if (event.bucket === "reserved") {
      reserved += event.quantity;
    } else {
      taken += event.quantity;
    }
  }

  return { reserved, taken };
}

function vacationSliceInPeriod(
  events: ContractYearLeaveUsageEvent[],
  periodStart: string,
  periodEnd: string | null,
): number {
  let total = 0;

  for (const event of events) {
    const isPersonal =
      event.leaveTypeCategory.toUpperCase() === "PERSONAL" ||
      event.leaveTypeCode.toUpperCase() === "PERSONAL" ||
      event.leaveTypeCode.toUpperCase() === "PERS";
    if (!isPersonal) {
      continue;
    }
    if (!dateInPeriod(event.startDate, periodStart, periodEnd)) {
      continue;
    }

    const slice = event.vacationSliceQuantity;
    if (slice == null || !Number.isFinite(slice) || slice <= 0) {
      continue;
    }

    total += slice;
  }

  return total;
}

/**
 * Build current-year leave display figures from year rows + usage events.
 */
export function computeContractYearLeaveDisplay(input: {
  leaveTypeCategory: string;
  leaveTypeCode: string;
  leaveYears: ContractYearEntitlementRow[];
  currentYearIndex: number;
  usage: ContractYearLeaveUsageEvent[];
}): ContractYearLeaveDisplay {
  const { leaveTypeCategory, leaveTypeCode, leaveYears, currentYearIndex, usage } =
    input;

  const currentYear = leaveYears.find(
    (year) => year.yearIndex === currentYearIndex,
  );

  if (!currentYear) {
    return {
      yearGrant: null,
      additionalDays: null,
      rolledOverFromPriorYears: 0,
      reservedInYear: 0,
      takenInYear: 0,
      remainingInYear: null,
      usedWholeContractBalanceFallback: true,
    };
  }

  const { grant: yearGrant, additional: additionalDays } = yearGrantForType(
    currentYear,
    leaveTypeCategory,
    leaveTypeCode,
  );

  if (yearGrant == null) {
    return {
      yearGrant: null,
      additionalDays: null,
      rolledOverFromPriorYears: 0,
      reservedInYear: 0,
      takenInYear: 0,
      remainingInYear: null,
      usedWholeContractBalanceFallback: true,
    };
  }

  const isVacation =
    leaveTypeCategory.toUpperCase() === "VACATION" ||
    leaveTypeCode.toUpperCase() === "VAC";
  const isSick =
    leaveTypeCategory.toUpperCase() === "SICK" ||
    leaveTypeCode.toUpperCase() === "SICK";

  let rolledOverFromPriorYears = 0;

  if (isVacation) {
    for (const year of leaveYears) {
      if (year.yearIndex >= currentYearIndex) {
        continue;
      }

      const prior = yearGrantForType(year, leaveTypeCategory, leaveTypeCode);
      if (prior.grant == null) {
        continue;
      }

      const priorUsage = usageInPeriod(
        usage,
        leaveTypeCategory,
        leaveTypeCode,
        year.periodStart,
        year.periodEnd,
      );
      const priorSlice = vacationSliceInPeriod(
        usage,
        year.periodStart,
        year.periodEnd,
      );
      const used = priorUsage.reserved + priorUsage.taken + priorSlice;
      rolledOverFromPriorYears += Math.max(0, prior.grant - used);
    }
  }

  // Sick (and personal) do not roll unused prior-year grant into this year.
  if (isSick) {
    rolledOverFromPriorYears = 0;
  }

  const inYear = usageInPeriod(
    usage,
    leaveTypeCategory,
    leaveTypeCode,
    currentYear.periodStart,
    currentYear.periodEnd,
  );

  let reservedInYear = inYear.reserved;
  let takenInYear = inYear.taken;

  if (isVacation) {
    // Personal slice moves vacation without a VAC request — fold it in.
    for (const event of usage) {
      const isPersonal =
        event.leaveTypeCategory.toUpperCase() === "PERSONAL" ||
        event.leaveTypeCode.toUpperCase() === "PERSONAL" ||
        event.leaveTypeCode.toUpperCase() === "PERS";
      if (!isPersonal) continue;
      if (
        !dateInPeriod(
          event.startDate,
          currentYear.periodStart,
          currentYear.periodEnd,
        )
      ) {
        continue;
      }
      const sliceQty = event.vacationSliceQuantity;
      if (sliceQty == null || !Number.isFinite(sliceQty) || sliceQty <= 0) {
        continue;
      }
      if (event.bucket === "reserved") {
        reservedInYear += sliceQty;
      } else {
        takenInYear += sliceQty;
      }
    }
  }

  const remainingInYear = Math.max(
    0,
    yearGrant + rolledOverFromPriorYears - reservedInYear - takenInYear,
  );

  return {
    yearGrant,
    additionalDays,
    rolledOverFromPriorYears,
    reservedInYear,
    takenInYear,
    remainingInYear,
    usedWholeContractBalanceFallback: false,
  };
}

export type YearScopedBalanceAmounts = {
  yearScoped: boolean;
  yearIndex: number | null;
  entitlement: string;
  reserved: string;
  taken: string;
  availableBalance: string;
  rolledOverFromPriorYears: string | null;
};

function formatDisplayQuantity(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Number(value.toFixed(4)));
}

/**
 * Overlay contract-year figures onto ledger balance strings for UI display.
 * When year rows lack a grant for the type, returns the ledger amounts unchanged.
 */
export function resolveYearScopedBalanceAmounts(input: {
  leaveTypeCategory: string;
  leaveTypeCode: string;
  leaveYears: ContractYearEntitlementRow[];
  currentYearIndex: number | null;
  usage: ContractYearLeaveUsageEvent[];
  ledger: {
    entitlement: string;
    reserved: string;
    taken: string;
    availableBalance: string;
  };
}): YearScopedBalanceAmounts {
  if (input.currentYearIndex == null) {
    return {
      yearScoped: false,
      yearIndex: null,
      entitlement: input.ledger.entitlement,
      reserved: input.ledger.reserved,
      taken: input.ledger.taken,
      availableBalance: input.ledger.availableBalance,
      rolledOverFromPriorYears: null,
    };
  }

  const yearDisplay = computeContractYearLeaveDisplay({
    leaveTypeCategory: input.leaveTypeCategory,
    leaveTypeCode: input.leaveTypeCode,
    leaveYears: input.leaveYears,
    currentYearIndex: input.currentYearIndex,
    usage: input.usage,
  });

  const useYear =
    !yearDisplay.usedWholeContractBalanceFallback &&
    yearDisplay.remainingInYear != null &&
    yearDisplay.yearGrant != null;

  if (!useYear) {
    return {
      yearScoped: false,
      yearIndex: null,
      entitlement: input.ledger.entitlement,
      reserved: input.ledger.reserved,
      taken: input.ledger.taken,
      availableBalance: input.ledger.availableBalance,
      rolledOverFromPriorYears: null,
    };
  }

  return {
    yearScoped: true,
    yearIndex: input.currentYearIndex,
    entitlement: formatDisplayQuantity(yearDisplay.yearGrant!),
    reserved: formatDisplayQuantity(yearDisplay.reservedInYear),
    taken: formatDisplayQuantity(yearDisplay.takenInYear),
    availableBalance: formatDisplayQuantity(yearDisplay.remainingInYear!),
    rolledOverFromPriorYears:
      yearDisplay.rolledOverFromPriorYears > 0
        ? formatDisplayQuantity(yearDisplay.rolledOverFromPriorYears)
        : null,
  };
}
