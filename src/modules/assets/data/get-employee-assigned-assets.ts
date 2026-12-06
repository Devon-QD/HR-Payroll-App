import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  mapEmployeeAssignedAssets,
  type EmployeeAssignedAsset,
} from "@/src/modules/assets/lib/employee-assigned-asset";

export type {
  EmployeeAssignedAsset,
  EmployeeAssignedAssetSource,
} from "@/src/modules/assets/lib/employee-assigned-asset";

export {
  assetDisplayName,
  assetDisplayTag,
  mapEmployeeAssignedAsset,
  mapEmployeeAssignedAssets,
} from "@/src/modules/assets/lib/employee-assigned-asset";

const employeeAssignedAssetSelect = {
  id: true,
  assetNumber: true,
  assetTag: true,
  manufacturer: true,
  modelName: true,
  status: true,
  condition: true,
  assignedEmployeeId: true,
  locationId: true,
  /** Open custody only — same join as the asset register. */
  assignments: {
    where: { returnedAt: null },
    take: 1,
    orderBy: { assignedAt: "desc" as const },
    select: {
      id: true,
      assignmentType: true,
      assignedAt: true,
      expectedReturnAt: true,
    },
  },
} satisfies Prisma.AssetSelect;

/**
 * Assets currently assigned to an employee (open custody).
 *
 * Same source of truth as the Assets register / employee assets tab /
 * `countEmployeeOpenCustody`: `Asset.assignedEmployeeId` (not a copy table).
 *
 * Safe for server component props or a thin server action wrapping this query.
 */
/**
 * `scope` limits the rows to a viewer's asset access. Leave it out only for
 * custody-obligation checks (offboarding clearance must see every open item).
 */
export async function getEmployeeAssignedAssets(
  employeeId: string,
  organizationId?: string | null,
  scope: Prisma.AssetWhereInput = {},
): Promise<EmployeeAssignedAsset[]> {
  if (!employeeId) {
    return [];
  }

  const orgId = organizationId ?? (await getSessionOrganizationId());
  if (!orgId) {
    return [];
  }

  const rows = await prisma.asset.findMany({
    where: {
      AND: [scope],
      organizationId: orgId,
      archivedAt: null,
      assignedEmployeeId: employeeId,
    },
    orderBy: [{ assetNumber: "asc" }],
    select: employeeAssignedAssetSelect,
  });

  return mapEmployeeAssignedAssets(rows);
}
