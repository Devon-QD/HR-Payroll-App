import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type DashboardSummary = {
  /** Active staff. Board members are payroll-only and never counted here. */
  headcount: { employees: number } | null;
  latestPayRun: {
    id: string;
    runNumber: string;
    periodName: string;
    status: string;
  } | null;
};

/**
 * Headline numbers for the dashboard tiles. Each part loads only when the
 * viewer may see that area, and everything is scoped to their organization.
 */
export async function getDashboardSummary(input: {
  canViewPeople: boolean;
  canViewPayroll: boolean;
}): Promise<DashboardSummary> {
  const organizationId = await getSessionOrganizationId();

  if (!organizationId) {
    return { headcount: null, latestPayRun: null };
  }

  const activeStatuses = ["ACTIVE", "ON_LEAVE"] as const;

  const [headcountRows, latestPayRun] = await Promise.all([
    input.canViewPeople
      ? prisma.employee.count({
          where: {
            organizationId,
            isArchived: false,
            employmentStatus: { in: [...activeStatuses] },
            ...staffOnlyEmployeeWhere(),
          },
        })
      : Promise.resolve(null),
    input.canViewPayroll
      ? prisma.payRun.findFirst({
          where: { organizationId, runKind: "REGULAR" },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            runNumber: true,
            status: true,
            payrollPeriod: { select: { name: true } },
          },
        })
      : Promise.resolve(null),
  ]);

  const headcount =
    headcountRows === null ? null : { employees: headcountRows };

  return {
    headcount,
    latestPayRun: latestPayRun
      ? {
          id: latestPayRun.id,
          runNumber: latestPayRun.runNumber,
          periodName: latestPayRun.payrollPeriod.name,
          status: latestPayRun.status,
        }
      : null,
  };
}
