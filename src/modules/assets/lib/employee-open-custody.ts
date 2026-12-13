import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export {
  ASSETS_RETAINED_NOTES_PREFIX,
  employeeAssetsReturnHref,
  hasOffboardingAssetExceptionReason,
  mergeAssetExceptionIntoOffboardingNotes,
  offboardingOpenWithAssetsBlockMessage,
  openCustodyOffboardingBlockMessage,
  requiresOffboardingAssetException,
  shouldBlockOffboardingReturnAssets,
} from "@/src/modules/assets/lib/employee-open-custody-policy";

/** List + types for offboarding modal — same assignedEmployeeId custody filter. */
export {
  getEmployeeAssignedAssets,
  type EmployeeAssignedAsset,
} from "@/src/modules/assets/data/get-employee-assigned-assets";

/**
 * Open employee custody = assets currently pointing at the employee
 * (assignedEmployeeId). Matches the employee assets tab / ESS list.
 */
export async function countEmployeeOpenCustody(
  employeeId: string,
  organizationId?: string | null,
): Promise<number> {
  const orgId = organizationId ?? (await getSessionOrganizationId());
  if (!orgId) {
    return 0;
  }

  return prisma.asset.count({
    where: {
      organizationId: orgId,
      archivedAt: null,
      assignedEmployeeId: employeeId,
    },
  });
}

/** Equipment this person holds and has not yet confirmed receiving. */
export function countUnconfirmedReceipts(
  employeeId: string,
  organizationId: string,
): Promise<number> {
  return prisma.assetAssignment.count({
    where: {
      organizationId,
      employeeId,
      returnedAt: null,
      receiptAcknowledgedAt: null,
      asset: { archivedAt: null, assignedEmployeeId: employeeId },
    },
  });
}
