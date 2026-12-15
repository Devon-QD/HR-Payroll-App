import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { countApprovedExpensesForPayRun } from "@/src/modules/expenses/data/get-expenses";
import { DutyPayNotice } from "@/src/modules/hr/components/duty-card";
import { listDutyOpenForPay } from "@/src/modules/hr/data/get-duty-sign-offs";
import { PayRunDetailView } from "@/src/modules/payroll/components/pay-run-detail";
import { getPayRunPaymentStatusSummary } from "@/src/modules/payroll/data/get-payroll-payments";
import { getPayRunDetail } from "@/src/modules/payroll/data/get-pay-runs";
import { isPeriodRemittanceLedgerComplete } from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import { RegistryReferencesCard } from "@/src/modules/registry/components/registry-references-card";
import { findLeftOutPeople } from "@/src/modules/payroll/data/get-left-out-people";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { isPayRunApprovalRequired } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Pay run",
};

export const dynamic = "force-dynamic";

type PayRunPageProps = {
  params: Promise<{ id: string }>;
};

export default async function PayRunPage({ params }: PayRunPageProps) {
  const [{ id }, capabilities] = await Promise.all([
    params,
    requirePayrollViewAccess(),
  ]);
  const [run, paymentSummary, pendingExpenseCount] = await Promise.all([
    getPayRunDetail(id, { actorUserId: capabilities.userId }),
    getPayRunPaymentStatusSummary(id),
    countApprovedExpensesForPayRun(id),
  ]);

  if (!run) {
    notFound();
  }

  const [remittanceComplete, organizationId] = await Promise.all([
    isPeriodRemittanceLedgerComplete({
      periodId: run.period.id,
      periodKey: run.period.periodKey,
      actorUserId: capabilities.userId,
    }),
    getSessionOrganizationId(),
  ]);
  const recordDeletionAllowed = organizationId
    ? await isRecordDeletionAllowed(organizationId)
    : false;

  const leftOut =
    organizationId && run.runKind === "REGULAR" && (run.status === "DRAFT" || run.status === "APPROVED")
      ? await findLeftOutPeople({
          organizationId,
          payeeGroup: effectivePayRunPayeeGroup(run.payeeGroup),
          periodStart: new Date(run.period.periodStart),
          periodEnd: new Date(run.period.periodEnd),
          onRun: run.payslips.map((slip) => slip.employeeId),
        })
      : [];

  const dutyForms =
    organizationId && (run.status === "DRAFT" || run.status === "APPROVED")
      ? await listDutyOpenForPay(organizationId, { employeeIds: run.payslips.filter((slip) => !slip.isExcluded).map((slip) => slip.employeeId), periodEnd: run.period.periodEnd.slice(0, 10) })
      : [];

  return (
    <PayRunDetailView
      leftOut={leftOut}
      dutyNotice={<DutyPayNotice forms={dutyForms} />}
      run={run}
      canManage={capabilities.can("payroll.manage")}
      canApproveRun={canApprovePayroll(
        capabilities.permissions,
        "payroll.pay_runs.approve",
      )}
      recordDeletionAllowed={recordDeletionAllowed}
      viewerApprovedRun={
        isPayRunApprovalRequired() && run.approvedById === capabilities.userId
      }
      paymentSummary={paymentSummary}
      remittanceComplete={remittanceComplete}
      pendingExpenseCount={pendingExpenseCount}
      references={
        <RegistryReferencesCard
          target={{ type: "PAY_RUN", id: run.id, label: `${run.period.name} · ${run.runNumber}` }}
          returnTo={`/payroll/runs/${run.id}`}
        />
      }
    />
  );
}
