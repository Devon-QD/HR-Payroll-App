/**
 * Physical verification campaign helpers (A3-01 / A3-03).
 * Client-safe enums — keep in sync with prisma `assets` verification enums.
 */

export const ASSET_VERIFICATION_CAMPAIGN_STATUSES = [
  "DRAFT",
  "OPEN",
  "CLOSED",
  "CANCELLED",
] as const;

export const ASSET_VERIFICATION_OBSERVATIONS = [
  "PENDING",
  "OK",
  "MISSING",
  "DAMAGED",
  "UNEXPECTED",
] as const;

export const ASSET_VERIFICATION_RECONCILE_ACTIONS = [
  "NONE",
  "UPDATE_CONDITION",
  "MARK_LOST",
  "MARK_IN_REPAIR",
] as const;

/** Observations that count as a completed check (not still pending). */
export const ASSET_VERIFICATION_OBSERVED = [
  "OK",
  "MISSING",
  "DAMAGED",
  "UNEXPECTED",
] as const;

/** Observations that contribute to variance on close / progress. */
export const ASSET_VERIFICATION_VARIANCE = [
  "MISSING",
  "DAMAGED",
  "UNEXPECTED",
] as const;

export type AssetVerificationCampaignStatusValue =
  (typeof ASSET_VERIFICATION_CAMPAIGN_STATUSES)[number];
export type AssetVerificationObservationValue =
  (typeof ASSET_VERIFICATION_OBSERVATIONS)[number];
export type AssetVerificationReconcileActionValue =
  (typeof ASSET_VERIFICATION_RECONCILE_ACTIONS)[number];

function includesValue<T extends string>(
  values: readonly T[],
  value: string,
): value is T {
  return (values as readonly string[]).includes(value);
}

export function parseVerificationCampaignStatus(
  value: string | undefined | null,
): AssetVerificationCampaignStatusValue | null {
  if (!value) return null;
  return includesValue(ASSET_VERIFICATION_CAMPAIGN_STATUSES, value)
    ? value
    : null;
}

export function parseVerificationObservation(
  value: string | undefined | null,
): AssetVerificationObservationValue | null {
  if (!value) return null;
  return includesValue(ASSET_VERIFICATION_OBSERVATIONS, value) ? value : null;
}

export function parseVerificationReconcileAction(
  value: string | undefined | null,
): AssetVerificationReconcileActionValue | null {
  if (!value) return null;
  return includesValue(ASSET_VERIFICATION_RECONCILE_ACTIONS, value)
    ? value
    : null;
}

/** Observations that may be recorded from scan UI (not PENDING). */
export function parseScanObservation(
  value: string | undefined | null,
): Exclude<AssetVerificationObservationValue, "PENDING"> | null {
  const parsed = parseVerificationObservation(value);
  if (!parsed || parsed === "PENDING") return null;
  return parsed;
}

export function isVarianceObservation(
  observation: AssetVerificationObservationValue,
): boolean {
  return includesValue(ASSET_VERIFICATION_VARIANCE, observation);
}

export function isObservedObservation(
  observation: AssetVerificationObservationValue,
): boolean {
  return includesValue(ASSET_VERIFICATION_OBSERVED, observation);
}

/** Statuses excluded from a verification start snapshot. */
export const VERIFICATION_SNAPSHOT_EXCLUDED_STATUSES = [
  "RETIRED",
  "LOST",
  "STOLEN",
] as const;

export function recountCampaignTotals(
  observations: readonly AssetVerificationObservationValue[],
): { observedCount: number; varianceCount: number } {
  let observedCount = 0;
  let varianceCount = 0;
  for (const observation of observations) {
    if (isObservedObservation(observation)) {
      observedCount += 1;
    }
    if (isVarianceObservation(observation)) {
      varianceCount += 1;
    }
  }
  return { observedCount, varianceCount };
}
