/**
 * Pure helpers for employment-contract date non-overlap rules.
 * Dates are ISO calendar strings `YYYY-MM-DD`.
 */

export type ContractDateRange = {
  startDate: string;
  endDate: string | null;
};

/** Mid-term changes that must not invent a second row for the same dates. */
export const SAME_PERIOD_CONTRACT_CHANGE_TYPES = new Set([
  "AMENDMENT",
  "SALARY_ADJUSTMENT",
  "POSITION_CHANGE",
]);

/**
 * Inclusive ranges overlap when each starts on or before the other's end.
 * A null end date is treated as open-ended (still active).
 */
export function contractRangesOverlap(
  a: ContractDateRange,
  b: ContractDateRange,
): boolean {
  const aEnd = a.endDate ?? "9999-12-31";
  const bEnd = b.endDate ?? "9999-12-31";

  return a.startDate <= bEnd && b.startDate <= aEnd;
}

export function contractPeriodsIdentical(
  a: ContractDateRange,
  b: ContractDateRange,
): boolean {
  return a.startDate === b.startDate && a.endDate === b.endDate;
}

/**
 * Effective occupancy end for overlap checks — early termination shortens
 * the period so a renewal after termination is not blocked.
 */
export function effectiveContractOccupancyEnd(input: {
  endDate: string | null;
  terminationDate: string | null;
}): string | null {
  const { endDate, terminationDate } = input;
  if (endDate && terminationDate) {
    return terminationDate < endDate ? terminationDate : endDate;
  }
  return terminationDate ?? endDate;
}

export type ExistingEmployeeContractPeriod = ContractDateRange & {
  id: string;
  contractNumber?: string | null;
};

/**
 * Returns an existing employee contract that would produce a duplicate or
 * overlapping period. Pass `ignoreContractId` when updating a row in place.
 */
export function findConflictingEmployeeContractPeriod(input: {
  proposed: ContractDateRange;
  existing: ExistingEmployeeContractPeriod[];
  ignoreContractId?: string | null;
}): ExistingEmployeeContractPeriod | null {
  for (const contract of input.existing) {
    if (input.ignoreContractId && contract.id === input.ignoreContractId) {
      continue;
    }

    if (contractRangesOverlap(input.proposed, contract)) {
      return contract;
    }
  }

  return null;
}

/**
 * Renewal / extension starts the day after the previous effective end,
 * so the new range must not overlap the previous one.
 */
export function renewalOverlapsPrevious(args: {
  previousEndDate: string | null;
  previousTerminationDate: string | null;
  previousStatus: string;
  renewalStartDate: string;
}): boolean {
  const closedEarly =
    args.previousStatus === "TERMINATED" ||
    args.previousStatus === "CANCELLED" ||
    Boolean(args.previousTerminationDate);

  const previousEnd = closedEarly
    ? (args.previousTerminationDate ?? args.previousEndDate)
    : (args.previousEndDate ?? args.previousTerminationDate);

  if (!previousEnd) {
    return false;
  }

  return args.renewalStartDate <= previousEnd;
}
