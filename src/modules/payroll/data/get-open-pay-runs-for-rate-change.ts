import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  OPEN_PAY_RUN_STATUSES,
  type OpenPayRunForRateChange,
} from "@/src/modules/payroll/lib/rate-change-impact";

/**
 * Draft and approved pay runs: the ones a statutory rate save recalculates.
 * Rate forms use this to warn before saving.
 */
export async function getOpenPayRunsForRateChange(): Promise<OpenPayRunForRateChange[]> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return [];
  const runs = await prisma.payRun.findMany({
    where: { organizationId, status: { in: [...OPEN_PAY_RUN_STATUSES] } },
    select: {
      id: true,
      runNumber: true,
      approvedAt: true,
      payrollPeriod: { select: { name: true, year: true, periodEnd: true } },
    },
    orderBy: { payrollPeriod: { periodEnd: "asc" } },
  });
  return runs.map((run) => ({
    id: run.id,
    runNumber: run.runNumber,
    periodName: run.payrollPeriod.name,
    periodYear: run.payrollPeriod.year,
    periodEndKey: run.payrollPeriod.periodEnd.toISOString().slice(0, 10),
    approved: Boolean(run.approvedAt),
  }));
}
