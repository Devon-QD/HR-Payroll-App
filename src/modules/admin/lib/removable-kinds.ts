/**
 * Records people add in the app that can be deleted permanently through
 * RemoveRecordButton (Settings → Security switches covers them all).
 * Client-safe: the rules live in services/record-removal.ts.
 */
export const REMOVABLE_KINDS = [
  "appraisalTemplate",
  "appraisalRound",
  "organizationHoliday",
  "leaveType",
  "leaveEntitlementRule",
  "correspondenceTemplate",
  "employeeCorrespondence",
  "employeeOnboardingCase",
  "employeeOffboardingCase",
  "allowanceCategory",
  "payeTaxConfig",
  "payrollComponentDefinition",
  "employeePayrollRecurringItem",
  "expenseCategory",
  "financialInstitution",
  "location",
  "assetManagementGroup",
  "assetCategory",
  "assetField",
  "assetClassification",
  "assetAccessGrant",
  "departmentAssetRole",
  "assetVerificationCampaign",
  "consumableItem",
  "consumableCategory",
  "supplier",
  "consumableMovement",
  "consumableKit",
  "consumableOrder",
  "consumableCount",
  "employmentModel",
  "employmentField",
  "registryReferenceType",
  "registryDestination",
  "registryCategory",
  "registryRecord",
  "numberingSequence",
  "user",
] as const;

export type RemovableKind = (typeof REMOVABLE_KINDS)[number];

export function isRemovableKind(value: unknown): value is RemovableKind {
  return typeof value === "string" && (REMOVABLE_KINDS as readonly string[]).includes(value);
}
