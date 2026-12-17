import { inclusiveContractMonths, monthsWorked } from "@/src/modules/payroll/lib/calculate-gratuity";

const MONTHS_PER_YEAR = 12;

function roundLeaveQuantity(value: number): number {
  return Math.round(value * 100) / 100;
}

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

/**
 * Whole months of service completed before `asOf`.
 * Same calendar day is 0. Used for entitlement-rule bounds, not contract length.
 */
export function completedServiceMonths(serviceStart: Date, asOf: Date): number {
  const start = startOfUtcDay(serviceStart);
  const end = startOfUtcDay(asOf);

  if (end.getTime() <= start.getTime()) {
    return 0;
  }

  let months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());

  if (end.getUTCDate() < start.getUTCDate()) {
    months -= 1;
  }

  return Math.max(0, months);
}

/**
 * Months of service for leave rules: completed months (as before), or a month
 * that has started counts too.
 */
export function serviceMonthsFor(
  serviceStart: Date,
  asOf: Date,
  method: "COMPLETED" | "STARTED" = "COMPLETED",
): number {
  const completed = completedServiceMonths(serviceStart, asOf);
  if (method === "COMPLETED") return completed;
  const start = startOfUtcDay(serviceStart);
  const end = startOfUtcDay(asOf);
  if (end.getTime() <= start.getTime()) return 0;
  const boundary = new Date(start);
  boundary.setUTCMonth(boundary.getUTCMonth() + completed);
  return end.getTime() > boundary.getTime() ? completed + 1 : completed;
}

export type ServiceBoundedEntitlementRule = {
  leaveTypeId: string;
  minimumServiceMonths: number;
  maximumServiceMonths: number | null;
};

/**
 * `serviceMonths === null` means tenure could not be evaluated.
 * In that case every rule stays eligible (do not invent a tenure figure).
 */
export function entitlementRuleMatchesServiceMonths(
  rule: Pick<
    ServiceBoundedEntitlementRule,
    "minimumServiceMonths" | "maximumServiceMonths"
  >,
  serviceMonths: number | null,
): boolean {
  if (serviceMonths === null) {
    return true;
  }

  if (serviceMonths < rule.minimumServiceMonths) {
    return false;
  }

  if (
    rule.maximumServiceMonths != null &&
    serviceMonths > rule.maximumServiceMonths
  ) {
    return false;
  }

  return true;
}

/**
 * First matching rule per leave type. `rulesSorted` must already be ordered
 * by priority (desc) then minimum service months (desc), matching the query.
 */
export function selectGrantRules<T extends ServiceBoundedEntitlementRule>(
  rulesSorted: T[],
  serviceMonths: number | null,
): T[] {
  const selected = new Map<string, T>();

  for (const rule of rulesSorted) {
    if (selected.has(rule.leaveTypeId)) {
      continue;
    }

    if (!entitlementRuleMatchesServiceMonths(rule, serviceMonths)) {
      continue;
    }

    selected.set(rule.leaveTypeId, rule);
  }

  return [...selected.values()];
}

/**
 * Signed entitlement change to post on the ledger.
 * Returns null when the resulting entitlement is unchanged (no double-post).
 */
export function entitlementQuantityDelta(
  previous: number | string,
  next: number | string,
): number | null {
  const before = Number(previous);
  const after = Number(next);

  if (!Number.isFinite(before) || !Number.isFinite(after)) {
    throw new Error("Entitlement quantities must be valid numbers.");
  }

  const delta = roundLeaveQuantity(after - before);

  return delta === 0 ? null : delta;
}

/** Pure day count for contract-period leave entitlement (client + server). */
export function calculateContractLeaveEntitlementDays({
  annualEntitlement,
  contractStart,
  contractEnd,
  prorate,
  prorateFinalYear = false,
  partMonths = "WHOLE_MONTH",
}: {
  annualEntitlement: number | string;
  contractStart: Date;
  contractEnd: Date;
  /** prorateFirstYear: scale a contract of 12 months or less. */
  prorate: boolean;
  /**
   * When true, a contract longer than 12 months grants each full year plus
   * a prorated remainder. A shorter contract is prorated as its only year.
   * When false, the historical single-year cap is unchanged.
   */
  prorateFinalYear?: boolean;
  /** How a part month counts (Leave year settings). */
  partMonths?: "WHOLE_MONTH" | "BY_DAYS";
}): number {
  const annual = Number(annualEntitlement);

  if (!Number.isFinite(annual) || annual < 0) {
    throw new Error(
      "Annual leave entitlement must be a valid non-negative number.",
    );
  }

  if (!prorate && !prorateFinalYear) {
    return roundLeaveQuantity(annual);
  }

  const contractMonths =
    partMonths === "BY_DAYS"
      ? monthsWorked(contractStart, contractEnd)
      : inclusiveContractMonths(contractStart, contractEnd);

  if (!prorateFinalYear) {
    const entitlement =
      (annual * Math.min(contractMonths, MONTHS_PER_YEAR)) / MONTHS_PER_YEAR;

    return roundLeaveQuantity(entitlement);
  }

  if (contractMonths <= MONTHS_PER_YEAR) {
    return roundLeaveQuantity((annual * contractMonths) / MONTHS_PER_YEAR);
  }

  const fullYears = Math.floor(contractMonths / MONTHS_PER_YEAR);
  const remainderMonths = contractMonths % MONTHS_PER_YEAR;
  const entitlement =
    annual * fullYears + (annual * remainderMonths) / MONTHS_PER_YEAR;

  return roundLeaveQuantity(entitlement);
}
