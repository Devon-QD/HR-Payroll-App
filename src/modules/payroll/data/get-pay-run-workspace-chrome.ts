import { prisma } from "@/lib/prisma";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { payRunPayeeGroupLabel } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";

export type PayRunWorkspaceChrome = {
  id: string;
  runNumber: string;
  status: string;
  statusLabel: string;
  periodName: string;
  runKind: "REGULAR" | "CORRECTION" | "OFF_CYCLE";
  payeeGroupLabel: string | null;
  employeeCount: number;
};

/**
 * Lightweight chrome for the pay-run workspace layout (sticky strip + tabs).
 * Avoids loading full payslip payloads on every tab navigation.
 */
export async function getPayRunWorkspaceChrome(
  payRunId: string,
): Promise<PayRunWorkspaceChrome | null> {
  const organization = await resolvePayrollOrganization();
  if (!organization) {
    return null;
  }

  const run = await prisma.payRun.findFirst({
    where: {
      id: payRunId,
      organizationId: organization.id,
    },
    select: {
      id: true,
      runNumber: true,
      status: true,
      runKind: true,
      payeeGroup: true,
      employeeCount: true,
      payrollPeriod: { select: { name: true } },
    },
  });

  if (!run) {
    return null;
  }

  return {
    id: run.id,
    runNumber: run.runNumber,
    status: run.status,
    statusLabel: payRunStatusLabel(run.status),
    periodName: run.payrollPeriod.name,
    runKind: run.runKind,
    payeeGroupLabel: payRunPayeeGroupLabel(run.payeeGroup),
    employeeCount: run.employeeCount,
  };
}
