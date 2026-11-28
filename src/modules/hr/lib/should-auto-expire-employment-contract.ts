import { EmploymentContractStatus } from "@/generated/prisma/client";
import {
  isFutureStartContract,
  isHistoricalEndedContract,
} from "@/src/modules/hr/lib/historical-contract";

const AUTO_EXPIRE_STATUSES = new Set<string>([
  EmploymentContractStatus.ACTIVE,
  EmploymentContractStatus.SUPERSEDED,
]);

function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/**
 * Past-end ACTIVE and SUPERSEDED contracts become EXPIRED so history shows
 * Expired rather than Current/Superseded after the term ends.
 *
 * Does not imply employment termination or access disablement — see
 * `docs/contract-expire-policy.md`.
 */
export function shouldAutoExpireEmploymentContract(input: {
  status: string;
  isCurrent?: boolean;
  endDate: Date | null;
  asOf?: Date;
}): boolean {
  if (!AUTO_EXPIRE_STATUSES.has(input.status)) {
    return false;
  }

  if (!input.endDate) {
    return false;
  }

  if (input.asOf) {
    const asOfStart = startOfUtcDay(input.asOf);
    return input.endDate.getTime() < asOfStart.getTime();
  }

  return isHistoricalEndedContract(input.endDate);
}

export function isLiveCurrentEmploymentContract(input: {
  status: string;
  isCurrent: boolean;
}): boolean {
  return (
    input.isCurrent && input.status === EmploymentContractStatus.ACTIVE
  );
}

/** ACTIVE term that has not yet reached its start date. */
export function isScheduledEmploymentContract(input: {
  status: string;
  isCurrent: boolean;
  startDate: string | Date;
  asOf?: Date;
}): boolean {
  if (
    input.status !== EmploymentContractStatus.ACTIVE ||
    input.isCurrent
  ) {
    return false;
  }

  const start =
    typeof input.startDate === "string"
      ? new Date(`${input.startDate}T12:00:00.000Z`)
      : input.startDate;

  return isFutureStartContract(start, input.asOf);
}
