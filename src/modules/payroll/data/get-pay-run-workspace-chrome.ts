import { cache } from "react";

import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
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
  /** Summary rail (record page v2): totals and dates. Read only. */
  currency: string;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  approvedAt: string | null;
  postedAt: string | null;
  /** Who created, approved and posted it. */
  people: DidStep[];
  /** The approver's note (required when there were variances). */
  approvalNote: string | null;
  /**
   * Gross pay of up to six regular runs for the same payees, oldest first,
   * ending with this run (or the latest before it): how gross moved.
   */
  recentGross: { label: string; gross: number }[];
};

/**
 * Lightweight chrome for the pay-run workspace layout (sticky strip + tabs).
 * Avoids loading full payslip payloads on every tab navigation. Shared by the
 * layout and the overview in one request.
 */
export const getPayRunWorkspaceChrome = cache(async (
  payRunId: string,
): Promise<PayRunWorkspaceChrome | null> => {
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
      currency: true,
      totalGross: true,
      totalDeductions: true,
      totalNet: true,
      createdAt: true,
      approvedAt: true,
      postedAt: true,
      createdById: true,
      approvedById: true,
      approvalNote: true,
      postedById: true,
      payrollPeriod: {
        select: { name: true, periodStart: true, periodEnd: true },
      },
    },
  });

  if (!run) {
    return null;
  }

  const [names, recent] = await Promise.all([
    userNames([run.createdById, run.approvedById, run.postedById]),
    prisma.payRun.findMany({
      where: {
        organizationId: organization.id,
        payeeGroup: run.payeeGroup,
        runKind: "REGULAR",
        payrollPeriod: { periodEnd: { lte: run.payrollPeriod.periodEnd } },
      },
      orderBy: [{ payrollPeriod: { periodEnd: "desc" } }, { createdAt: "desc" }],
      take: 12,
      select: {
        id: true,
        totalGross: true,
        payrollPeriodId: true,
        payrollPeriod: { select: { name: true } },
      },
    }),
  ]);
  // One point per period: the newest run of each (a re-run replaces a draft).
  const seenPeriods = new Set<string>();
  const recentGross = recent
    .filter((row) => {
      if (seenPeriods.has(row.payrollPeriodId)) return false;
      seenPeriods.add(row.payrollPeriodId);
      return true;
    })
    .slice(0, 6)
    .reverse()
    .map((row) => ({ label: row.payrollPeriod.name, gross: Number(row.totalGross) }));

  return {
    id: run.id,
    runNumber: run.runNumber,
    status: run.status,
    statusLabel: payRunStatusLabel(run.status),
    periodName: run.payrollPeriod.name,
    runKind: run.runKind,
    payeeGroupLabel: payRunPayeeGroupLabel(run.payeeGroup),
    employeeCount: run.employeeCount,
    currency: run.currency,
    totalGross: run.totalGross.toString(),
    totalDeductions: run.totalDeductions.toString(),
    totalNet: run.totalNet.toString(),
    periodStart: run.payrollPeriod.periodStart.toISOString().slice(0, 10),
    periodEnd: run.payrollPeriod.periodEnd.toISOString().slice(0, 10),
    createdAt: run.createdAt.toISOString(),
    approvedAt: run.approvedAt?.toISOString() ?? null,
    postedAt: run.postedAt?.toISOString() ?? null,
    approvalNote: run.approvalNote ?? null,
    recentGross,
    people: didSteps(names, [
      { action: "Created", userId: run.createdById, at: run.createdAt },
      { action: "Approved", userId: run.approvedById, at: run.approvedAt },
      { action: "Posted", userId: run.postedById, at: run.postedAt },
    ]),
  };
});
