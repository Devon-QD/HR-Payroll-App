function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/**
 * True when the contract's end date is strictly before today (UTC).
 * Used for paper cutover: past terms are recorded as EXPIRED history.
 */
export function isHistoricalEndedContract(endDate: Date | null): boolean {
  if (!endDate) {
    return false;
  }

  return startOfUtcDay(endDate).getTime() < startOfUtcDay().getTime();
}

/**
 * True when the contract start is strictly after today (UTC).
 * Future terms can be approved/activated as scheduled without becoming current.
 */
export function isFutureStartContract(
  startDate: Date,
  asOf: Date = new Date(),
): boolean {
  return startOfUtcDay(startDate).getTime() > startOfUtcDay(asOf).getTime();
}

/**
 * Inclusive occupancy: start ≤ asOf ≤ end (null end = open-ended).
 */
export function isContractInForceOn(input: {
  startDate: Date;
  endDate: Date | null;
  asOf?: Date;
}): boolean {
  const day = startOfUtcDay(input.asOf);
  if (startOfUtcDay(input.startDate).getTime() > day.getTime()) {
    return false;
  }

  if (
    input.endDate &&
    startOfUtcDay(input.endDate).getTime() < day.getTime()
  ) {
    return false;
  }

  return true;
}

export function dayBeforeUtc(date: Date): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - 1,
      12,
    ),
  );
}
