import type {
  AssetAssignmentType,
  AssetCondition,
  AssetStatus,
} from "@/generated/prisma/client";

/**
 * Slim assigned-asset row for offboarding modal (display + return).
 * Source of truth: Asset.assignedEmployeeId (+ open AssetAssignment).
 */
export type EmployeeAssignedAsset = {
  id: string;
  /** Prefer assetTag when set; otherwise assetNumber. */
  tag: string;
  assetNumber: string;
  assetTag: string | null;
  /** manufacturer + modelName, falling back to assetNumber. */
  name: string;
  status: AssetStatus;
  condition: AssetCondition;
  /** Custody snapshot fields used by return / concurrency. */
  assignedEmployeeId: string;
  locationId: string | null;
  openAssignment: {
    id: string;
    assignmentType: AssetAssignmentType;
    /** ISO timestamp. */
    assignedAt: string;
    /** ISO date (YYYY-MM-DD) when set (loans). */
    expectedReturnAt: string | null;
  } | null;
};

export type EmployeeAssignedAssetSource = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  manufacturer: string | null;
  modelName: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  assignedEmployeeId: string | null;
  locationId: string | null;
  assignments: Array<{
    id: string;
    assignmentType: AssetAssignmentType;
    assignedAt: Date;
    expectedReturnAt: Date | null;
  }>;
};

/** Product label used across register / kit / scan UI. */
export function assetDisplayName(input: {
  manufacturer: string | null;
  modelName: string | null;
  assetNumber: string;
}): string {
  const product = [input.manufacturer, input.modelName]
    .filter(Boolean)
    .join(" ");
  return product || input.assetNumber;
}

/** Tag column: physical tag when present, else register number. */
export function assetDisplayTag(input: {
  assetTag: string | null;
  assetNumber: string;
}): string {
  const tag = input.assetTag?.trim();
  return tag || input.assetNumber;
}

function toDateOnlyIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

/**
 * Maps a register/custody Asset row (with optional open assignment) into the
 * offboarding list shape. Skips rows that lost their assignee pointer.
 */
export function mapEmployeeAssignedAsset(
  row: EmployeeAssignedAssetSource,
): EmployeeAssignedAsset | null {
  if (!row.assignedEmployeeId) {
    return null;
  }

  const open = row.assignments[0] ?? null;

  return {
    id: row.id,
    tag: assetDisplayTag(row),
    assetNumber: row.assetNumber,
    assetTag: row.assetTag,
    name: assetDisplayName(row),
    status: row.status,
    condition: row.condition,
    assignedEmployeeId: row.assignedEmployeeId,
    locationId: row.locationId,
    openAssignment: open
      ? {
          id: open.id,
          assignmentType: open.assignmentType,
          assignedAt: open.assignedAt.toISOString(),
          expectedReturnAt: toDateOnlyIso(open.expectedReturnAt),
        }
      : null,
  };
}

export function mapEmployeeAssignedAssets(
  rows: EmployeeAssignedAssetSource[],
): EmployeeAssignedAsset[] {
  const out: EmployeeAssignedAsset[] = [];
  for (const row of rows) {
    const mapped = mapEmployeeAssignedAsset(row);
    if (mapped) out.push(mapped);
  }
  return out;
}
