import { prisma } from "@/lib/prisma";
import type { LeaveYearBasis } from "@/src/modules/hr/lib/leave-year";
import { loadOrganizationLeaveYearBasis } from "@/src/modules/hr/services/rolling-leave-cycles";

export type LeaveYearSettingsPageData = {
  basis: LeaveYearBasis;
  /** Leave types that override the organisation's leave year. */
  overrides: { id: string; name: string; basis: LeaveYearBasis }[];
};

export async function getLeaveYearSettings(
  organizationId: string,
): Promise<LeaveYearSettingsPageData> {
  const [basis, overrides] = await Promise.all([
    loadOrganizationLeaveYearBasis(prisma, organizationId),
    prisma.leaveType.findMany({
      where: { organizationId, isActive: true, leaveYearBasis: { not: null } },
      select: { id: true, name: true, leaveYearBasis: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    basis,
    overrides: overrides.flatMap((type) =>
      type.leaveYearBasis
        ? [{ id: type.id, name: type.name, basis: type.leaveYearBasis }]
        : [],
    ),
  };
}
