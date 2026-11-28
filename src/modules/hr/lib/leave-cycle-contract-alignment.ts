import {
  calculateContractEndDate,
  subtractOneCalendarDay,
} from "@/src/lib/contract-dates";

function isoDay(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  if (Number.isNaN(value.getTime())) {
    return null;
  }
  return value.toISOString().slice(0, 10);
}

export type LeaveCycleContractAlignmentInput = {
  cycleStart: Date | string;
  cycleEnd: Date | string;
  contractStartDate: Date | string;
  contractEndDate: Date | string | null | undefined;
  probationEndDate?: Date | string | null;
};

export type LeaveCycleStaleReason =
  | "cycle_shorter_than_contract"
  | "cycle_longer_than_contract"
  | "cycle_start_mismatch"
  | "matches_legacy_6m_end"
  | "matches_day_before_probation";

export type LeaveCycleContractAlignment = {
  aligned: boolean;
  /** True when cycleEnd is shorter than the contract end (stale short window). */
  cycleShorterThanContract: boolean;
  reasons: LeaveCycleStaleReason[];
  expectedCycleStart: string | null;
  expectedCycleEnd: string | null;
  actualCycleStart: string | null;
  actualCycleEnd: string | null;
};

/**
 * Leave balance cycles must follow the employment **contract** period
 * (startDate → endDate), never probation. Stale rows often still end on the
 * old 6M fixed-term end (day before the 6-month anniversary) or the day
 * before probationEndDate after the contract end was extended.
 */
export function assessLeaveCycleContractAlignment(
  input: LeaveCycleContractAlignmentInput,
): LeaveCycleContractAlignment {
  const actualCycleStart = isoDay(input.cycleStart);
  const actualCycleEnd = isoDay(input.cycleEnd);
  const expectedCycleStart = isoDay(input.contractStartDate);
  const expectedCycleEnd = isoDay(input.contractEndDate);
  const probationEnd = isoDay(input.probationEndDate);

  const reasons: LeaveCycleStaleReason[] = [];

  if (
    expectedCycleStart &&
    actualCycleStart &&
    actualCycleStart !== expectedCycleStart
  ) {
    reasons.push("cycle_start_mismatch");
  }

  if (!expectedCycleEnd || !actualCycleEnd) {
    return {
      aligned: reasons.length === 0 && Boolean(expectedCycleEnd),
      cycleShorterThanContract: false,
      reasons,
      expectedCycleStart,
      expectedCycleEnd,
      actualCycleStart,
      actualCycleEnd,
    };
  }

  if (actualCycleEnd === expectedCycleEnd && reasons.length === 0) {
    return {
      aligned: true,
      cycleShorterThanContract: false,
      reasons: [],
      expectedCycleStart,
      expectedCycleEnd,
      actualCycleStart,
      actualCycleEnd,
    };
  }

  if (actualCycleEnd < expectedCycleEnd) {
    reasons.push("cycle_shorter_than_contract");
  } else if (actualCycleEnd > expectedCycleEnd) {
    reasons.push("cycle_longer_than_contract");
  }

  if (expectedCycleStart) {
    const legacy6m = calculateContractEndDate(expectedCycleStart, "6M");
    if (legacy6m && actualCycleEnd === legacy6m) {
      reasons.push("matches_legacy_6m_end");
    }
  }

  if (probationEnd) {
    const dayBeforeProbation = subtractOneCalendarDay(probationEnd);
    if (dayBeforeProbation && actualCycleEnd === dayBeforeProbation) {
      reasons.push("matches_day_before_probation");
    }
  }

  return {
    aligned: false,
    cycleShorterThanContract: actualCycleEnd < expectedCycleEnd,
    reasons,
    expectedCycleStart,
    expectedCycleEnd,
    actualCycleStart,
    actualCycleEnd,
  };
}

/** True when a leave cycle should be rebuilt onto the contract period. */
export function leaveCycleNeedsContractRealignment(
  input: LeaveCycleContractAlignmentInput,
): boolean {
  const assessment = assessLeaveCycleContractAlignment(input);
  return !assessment.aligned && Boolean(assessment.expectedCycleEnd);
}
