import { formatDisplayDate } from "@/src/lib/format";
import {
  effectiveContractEnd,
  isPayEligibleContractStatus,
} from "@/src/modules/payroll/lib/payroll-period-adjustments";

/**
 * People still Active whose contract ended before the pay period starts.
 *
 * They have nothing to be paid for that month, so a regular run leaves them
 * out (payslip created EXCLUDED with this reason) instead of refusing the
 * whole group. Someone whose contract covers even one day of the period is
 * paid as usual, and someone with no contract or no known salary is left off
 * the run and named on it (see left-out.ts).
 */
export const ENDED_CONTRACT_REASON_PREFIX = "Contract ended";

const NEW_CONTRACT_STATUSES = new Set([
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "AWAITING_SIGNATURE",
]);

export type EndedContractInput = {
  status: string;
  startDate: Date;
  endDate: Date | null;
  terminationDate: Date | null;
};

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Why this person is left out of the period, or null when they are not. */
export function endedContractReason(
  contracts: readonly EndedContractInput[],
  period: { periodStart: Date; periodEnd: Date },
): string | null {
  const firstDay = dayKey(period.periodStart);
  const lastDay = dayKey(period.periodEnd);
  const spans = contracts
    .filter((contract) => isPayEligibleContractStatus(contract.status))
    .map((contract) => {
      const end = effectiveContractEnd(contract);
      return { start: dayKey(contract.startDate), end: end ? dayKey(end) : null };
    });

  if (spans.some((span) => span.start <= lastDay && (span.end == null || span.end >= firstDay))) {
    return null;
  }
  const last = spans
    .map((span) => span.end)
    .filter((end): end is string => end != null && end < firstDay)
    .sort()
    .at(-1);
  if (!last) {
    return null;
  }

  const renewal = contracts.some(
    (contract) =>
      NEW_CONTRACT_STATUSES.has(contract.status) &&
      dayKey(contract.startDate) <= lastDay &&
      dayKey(contract.startDate) > last,
  );
  return `${ENDED_CONTRACT_REASON_PREFIX} ${formatDisplayDate(last)}${
    renewal ? "; the new contract is not active yet" : ""
  }`;
}

export function isEndedContractReason(
  exclusionReason: string | null | undefined,
): boolean {
  return (exclusionReason ?? "").startsWith(`${ENDED_CONTRACT_REASON_PREFIX} `);
}
