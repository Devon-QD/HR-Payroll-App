/**
 * ESS asset self-service policy (A3-06).
 * Mutations require people.profile.view_own + open custody for the session employee.
 * Staff with assets.manage continue to use /assets/[id] — not these actions.
 */

import { ASSETS_ESS_CAPABILITY } from "@/src/modules/assets/lib/assets-authz-policy";
import type { AssetConditionValue } from "@/src/modules/assets/lib/asset-enums";

export const ASSETS_ESS_MUTATION_CAPABILITY = ASSETS_ESS_CAPABILITY;

/** Conditions an employee may report when filing damage. */
export const ESS_DAMAGE_CONDITIONS = [
  "GOOD",
  "FAIR",
  "POOR",
] as const satisfies readonly AssetConditionValue[];

export type EssDamageCondition = (typeof ESS_DAMAGE_CONDITIONS)[number];

export function canMutateEssOwnAsset(input: {
  hasProfileViewOwn: boolean;
  sessionEmployeeId: string | null | undefined;
  assetAssignedEmployeeId: string | null | undefined;
  openAssignmentEmployeeId: string | null | undefined;
}): boolean {
  if (!input.hasProfileViewOwn || !input.sessionEmployeeId) {
    return false;
  }
  if (input.assetAssignedEmployeeId !== input.sessionEmployeeId) {
    return false;
  }
  return input.openAssignmentEmployeeId === input.sessionEmployeeId;
}

export function canAcknowledgeAssetReceipt(input: {
  hasProfileViewOwn: boolean;
  sessionEmployeeId: string | null | undefined;
  assetAssignedEmployeeId: string | null | undefined;
  openAssignmentEmployeeId: string | null | undefined;
  receiptAcknowledgedAt: string | Date | null | undefined;
}): boolean {
  if (
    !canMutateEssOwnAsset({
      hasProfileViewOwn: input.hasProfileViewOwn,
      sessionEmployeeId: input.sessionEmployeeId,
      assetAssignedEmployeeId: input.assetAssignedEmployeeId,
      openAssignmentEmployeeId: input.openAssignmentEmployeeId,
    })
  ) {
    return false;
  }
  return !input.receiptAcknowledgedAt;
}

export function canReportAssetDamage(input: {
  hasProfileViewOwn: boolean;
  sessionEmployeeId: string | null | undefined;
  assetAssignedEmployeeId: string | null | undefined;
  openAssignmentEmployeeId: string | null | undefined;
  assetStatus: string | null | undefined;
}): boolean {
  if (
    !canMutateEssOwnAsset({
      hasProfileViewOwn: input.hasProfileViewOwn,
      sessionEmployeeId: input.sessionEmployeeId,
      assetAssignedEmployeeId: input.assetAssignedEmployeeId,
      openAssignmentEmployeeId: input.openAssignmentEmployeeId,
    })
  ) {
    return false;
  }
  const status = input.assetStatus ?? "";
  return status !== "RETIRED" && status !== "LOST" && status !== "STOLEN";
}

export function isEssDamageCondition(
  value: string | undefined | null,
): value is EssDamageCondition {
  return (
    !!value &&
    (ESS_DAMAGE_CONDITIONS as readonly string[]).includes(value)
  );
}
