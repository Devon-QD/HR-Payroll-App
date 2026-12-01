import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type DashboardSummary = {
  headcount: { employees: number; board: number } | null;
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
      ? prisma.employee.groupBy({
          by: ["workforceCategory"],
          where: {
            organizationId,
            isArchived: false,
            employmentStatus: { in: [...activeStatuses] },
          },
          _count: { _all: true },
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

  const headcount = headcountRows
    ? {
        employees: headcountRows
          .filter((row) => row.workforceCategory !== "BOARD")
          .reduce((sum, row) => sum + row._count._all, 0),
        board: headcountRows
          .filter((row) => row.workforceCategory === "BOARD")
          .reduce((sum, row) => sum + row._count._all, 0),
      }
    : null;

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
