import { cache } from "react";

import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { prisma } from "@/lib/prisma";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { payRunPayeeGroupLabel } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { batchStatusCountsAsDisburseSent } from "@/src/modules/payroll/lib/pay-run-close-policy";
import { isPayRunPosted, payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import type { PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";
import { isEmailSetUp } from "@/src/modules/notifications/services/smtp-config";
import { summarizePayslipDelivery } from "@/src/modules/payroll/lib/payslip-release";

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
  /** The bank and the payslips, once the run is posted. */
  pay: PayRunPayFacts | null;
};

/** What has happened since posting; the same rows closing the run looks at. */
async function payFacts(payRunId: string, organizationId: string): Promise<PayRunPayFacts | null> {
  const run = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId },
    select: {
      _count: { select: { payrollPayments: true } },
      achPaymentBatches: { orderBy: { createdAt: "desc" }, select: { status: true, releasedAt: true, releasedByUserId: true } },
      payslips: { select: { status: true, releasedAt: true, emailDeliveryStatus: true } },
    },
  });
  if (!run) return null;
  const sent = run.achPaymentBatches.filter((batch) => batchStatusCountsAsDisburseSent(batch.status));
  const latest = sent.find((batch) => batch.releasedAt) ?? null;
  const names = await userNames([latest?.releasedByUserId ?? null]);
  const slips = summarizePayslipDelivery(run.payslips, await isEmailSetUp(organizationId));
  return {
    prepared: run._count.payrollPayments > 0,
    paymentCount: run._count.payrollPayments,
    markedSent: sent.length > 0,
    sentBy: latest?.releasedByUserId ? (names.get(latest.releasedByUserId) ?? null) : null,
    sentAt: latest?.releasedAt?.toISOString() ?? null,
    postedCount: slips.postedCount,
    releasedCount: slips.releasedCount,
    unreleasedCount: slips.unreleasedCount,
    emailsPending: slips.pendingCount,
  };
}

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

  const [names, pay] = await Promise.all([
    userNames([run.createdById, run.approvedById, run.postedById]),
    isPayRunPosted(run.status) ? payFacts(run.id, organization.id) : null,
  ]);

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
    pay,
    people: didSteps(names, [
      { action: "Created", userId: run.createdById, at: run.createdAt },
      { action: "Approved", userId: run.approvedById, at: run.approvedAt },
      { action: "Posted", userId: run.postedById, at: run.postedAt },
    ]),
  };
});
