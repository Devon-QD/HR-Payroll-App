import { LeaveAccrualMethod } from "@/generated/prisma/enums";

/** Methods that post ledger accruals via the scheduled job (not annual grant). */
export const AUTOMATED_ACCRUAL_METHODS = [
  LeaveAccrualMethod.MONTHLY,
  LeaveAccrualMethod.PER_PAY_PERIOD,
] as const;

export type AutomatedAccrualMethod =
  (typeof AUTOMATED_ACCRUAL_METHODS)[number];

export function isAutomatedAccrualMethod(
  method: string | null | undefined,
): method is AutomatedAccrualMethod {
  return (
    method === LeaveAccrualMethod.MONTHLY ||
    method === LeaveAccrualMethod.PER_PAY_PERIOD
  );
}

/** Annual grant / manual / none — no scheduled accrual posting. */
export function usesUpfrontEntitlementGrant(
  method: string | null | undefined,
): boolean {
  return !isAutomatedAccrualMethod(method);
}

export function leaveAccrualPeriodKey(
  method: AutomatedAccrualMethod,
  asOf: Date,
): string {
  const year = asOf.getUTCFullYear();
  const month = String(asOf.getUTCMonth() + 1).padStart(2, "0");

  if (method === LeaveAccrualMethod.MONTHLY) {
    return `${year}-${month}`;
  }

  // Semi-monthly buckets: H1 = days 1–14, H2 = day 15+.
  const half = asOf.getUTCDate() < 15 ? "H1" : "H2";
  return `${year}-${month}-${half}`;
}

export function leaveAccrualReferenceId(
  leaveBalanceId: string,
  periodKey: string,
): string {
  return `${leaveBalanceId}:${periodKey}`;
}

export const LEAVE_ACCRUAL_REFERENCE_TYPE = "LEAVE_ACCRUAL";
export const LEAVE_CYCLE_CLOSE_REFERENCE_TYPE = "LEAVE_CYCLE_CLOSE";
export const LEAVE_CARRY_EXPIRY_REFERENCE_TYPE = "LEAVE_CARRY_EXPIRY";

/**
 * Quantity to post for one accrual period.
 * Prefers explicit `accrualAmount`; otherwise divides annual entitlement
 * by 12 (monthly) or 24 (per pay period).
 */
export function resolveAccrualQuantity(input: {
  method: AutomatedAccrualMethod;
  annualEntitlement: number | string;
  accrualAmount: number | string | null | undefined;
}): number {
  if (
    input.accrualAmount != null &&
    String(input.accrualAmount).trim() !== ""
  ) {
    const explicit = Number(input.accrualAmount);
    if (!Number.isFinite(explicit) || explicit < 0) {
      throw new Error("Invalid accrual amount.");
    }
    return roundLeaveQuantity(explicit);
  }

  const annual = Number(input.annualEntitlement);
  if (!Number.isFinite(annual) || annual < 0) {
    throw new Error("Invalid annual entitlement.");
  }

  const divisor =
    input.method === LeaveAccrualMethod.PER_PAY_PERIOD ? 24 : 12;
  return roundLeaveQuantity(annual / divisor);
}

export function roundLeaveQuantity(value: number): number {
  return Number(value.toFixed(4));
}

/**
 * Apply an accrual posting, respecting optional maximum balance cap.
 * Returns the quantity actually posted (may be less than requested).
 */
export function applyAccrualQuantity(input: {
  availableBalance: number | string;
  accrued: number | string;
  quantity: number | string;
  maximumBalance: number | string | null | undefined;
}): {
  postedQuantity: number;
  nextAccrued: number;
  nextAvailable: number;
  capped: boolean;
} {
  const available = Number(input.availableBalance);
  const accrued = Number(input.accrued);
  const requested = Number(input.quantity);

  if (![available, accrued, requested].every(Number.isFinite)) {
    throw new Error("Invalid accrual quantities.");
  }

  if (requested < 0) {
    throw new Error("Accrual quantity cannot be negative.");
  }

  let posted = requested;
  let capped = false;

  if (
    input.maximumBalance != null &&
    String(input.maximumBalance).trim() !== ""
  ) {
    const max = Number(input.maximumBalance);
    if (!Number.isFinite(max) || max < 0) {
      throw new Error("Invalid maximum balance.");
    }
    const room = Math.max(0, max - available);
    if (posted > room) {
      posted = room;
      capped = true;
    }
  }

  posted = roundLeaveQuantity(posted);

  return {
    postedQuantity: posted,
    nextAccrued: roundLeaveQuantity(accrued + posted),
    nextAvailable: roundLeaveQuantity(available + posted),
    capped,
  };
}

export type CarryForwardPlan = {
  carryQuantity: number;
  expireQuantity: number;
};

/**
 * Split remaining available leave at cycle close into carry-forward vs expiry.
 */
export function planCarryForward(input: {
  availableBalance: number | string;
  carryForwardAllowed: boolean;
  carryForwardLimit: number | string | null | undefined;
}): CarryForwardPlan {
  const available = Number(input.availableBalance);
  if (!Number.isFinite(available)) {
    throw new Error("Invalid available balance.");
  }

  const remaining = Math.max(0, available);

  if (!input.carryForwardAllowed || remaining <= 0) {
    return {
      carryQuantity: 0,
      expireQuantity: roundLeaveQuantity(remaining),
    };
  }

  let limit = remaining;
  if (
    input.carryForwardLimit != null &&
    String(input.carryForwardLimit).trim() !== ""
  ) {
    const parsed = Number(input.carryForwardLimit);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error("Invalid carry-forward limit.");
    }
    limit = parsed;
  }

  const carryQuantity = roundLeaveQuantity(Math.min(remaining, limit));
  const expireQuantity = roundLeaveQuantity(remaining - carryQuantity);

  return { carryQuantity, expireQuantity };
}

/**
 * Carried-over days nobody has used yet, so the ones lost when the carry-over
 * window closes. Leave taken in the year uses the carried-over days first:
 * 5 carried, 15 new and 5 taken leaves nothing to lose and 15 days.
 *
 * `used` is leave taken or booked for days before the window closes.
 */
export function unusedCarriedDays(input: {
  carriedForward: number;
  used: number;
  available: number;
}): number {
  const left = input.carriedForward - Math.max(0, input.used);
  return roundLeaveQuantity(Math.max(0, Math.min(left, input.available)));
}

/** Date after which carried-forward leave expires (UTC date). */
export function carryForwardExpiryOn(
  cycleStart: Date,
  carryForwardExpiryDays: number,
): Date {
  if (
    !Number.isFinite(carryForwardExpiryDays) ||
    carryForwardExpiryDays < 0
  ) {
    throw new Error("Invalid carry-forward expiry days.");
  }

  const expiry = new Date(
    Date.UTC(
      cycleStart.getUTCFullYear(),
      cycleStart.getUTCMonth(),
      cycleStart.getUTCDate(),
    ),
  );
  expiry.setUTCDate(expiry.getUTCDate() + carryForwardExpiryDays);
  return expiry;
}

export function isCarryForwardExpired(input: {
  cycleStart: Date;
  carryForwardExpiryDays: number | null | undefined;
  asOf: Date;
}): boolean {
  if (
    input.carryForwardExpiryDays == null ||
    input.carryForwardExpiryDays <= 0
  ) {
    return false;
  }

  const expiryOn = carryForwardExpiryOn(
    input.cycleStart,
    input.carryForwardExpiryDays,
  );
  const asOfUtc = Date.UTC(
    input.asOf.getUTCFullYear(),
    input.asOf.getUTCMonth(),
    input.asOf.getUTCDate(),
  );

  return asOfUtc >= expiryOn.getTime();
}
