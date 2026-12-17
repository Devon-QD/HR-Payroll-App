import { prisma } from "@/lib/prisma";
import type { LeaveCounting, LeaveYearBasis } from "@/src/modules/hr/lib/leave-year";
import {
  loadOrganizationLeaveCounting,
  loadOrganizationLeaveYearBasis,
} from "@/src/modules/hr/services/rolling-leave-cycles";

export type LeaveYearSettingsPageData = {
  basis: LeaveYearBasis;
  counting: LeaveCounting;
  /** Leave types that override the organisation's leave year. */
  overrides: { id: string; name: string; basis: LeaveYearBasis }[];
};

export async function getLeaveYearSettings(
  organizationId: string,
): Promise<LeaveYearSettingsPageData> {
  const [basis, counting, overrides] = await Promise.all([
    loadOrganizationLeaveYearBasis(prisma, organizationId),
    loadOrganizationLeaveCounting(prisma, organizationId),
    prisma.leaveType.findMany({
      where: { organizationId, isActive: true, leaveYearBasis: { not: null } },
      select: { id: true, name: true, leaveYearBasis: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    basis,
    counting,
    overrides: overrides.flatMap((type) =>
      type.leaveYearBasis
        ? [{ id: type.id, name: type.name, basis: type.leaveYearBasis }]
        : [],
    ),
  };
}
