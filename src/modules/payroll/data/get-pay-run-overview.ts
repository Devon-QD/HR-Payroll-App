import { countApprovedExpensesForPayRun } from "@/src/modules/expenses/data/get-expenses";
import { listDutyOpenForPay } from "@/src/modules/hr/data/get-duty-sign-offs";
import { getPayRunPaymentStatusSummary } from "@/src/modules/payroll/data/get-payroll-payments";
import { getPayRunDetail } from "@/src/modules/payroll/data/get-pay-runs";
import { isPeriodRemittanceLedgerComplete } from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getPayrollRetention } from "@/src/modules/payroll/data/payroll-retention";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { retentionBlocksDelete } from "@/src/modules/payroll/lib/payroll-retention";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { findLeftOutPeople } from "@/src/modules/payroll/data/get-left-out-people";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { getPayRunApproval, getPayRunMoves } from "@/src/modules/payroll/data/get-pay-run-moves";
import { getPreviousRunTotals } from "@/src/modules/payroll/data/get-previous-run-totals";
import { payRunChangeRows } from "@/src/modules/payroll/lib/pay-run-changes";
import { getPayRunProblems } from "@/src/modules/payroll/data/get-pay-run-problems";
import { getPayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import { groupPayProblems } from "@/src/modules/payroll/lib/pay-problem-groups";
import { getPayRunJob } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import { payRunMoves } from "@/src/modules/payroll/lib/pay-run-moves";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

/**
 * Everything the run's overview and the approver's review page show, read
 * once and in one place so the two can't disagree. Null when there is no run.
 */
export async function getPayRunOverview(id: string, capabilities: UserCapabilities) {
  const [run, chrome, paymentSummary, pendingExpenseCount] = await Promise.all([
    getPayRunDetail(id, { actorUserId: capabilities.userId }),
    getPayRunWorkspaceChrome(id),
    getPayRunPaymentStatusSummary(id),
    countApprovedExpensesForPayRun(id),
  ]);

  if (!run || !chrome) return null;

  const [remittanceComplete, organizationId] = await Promise.all([
    isPeriodRemittanceLedgerComplete({
      periodId: run.period.id,
      periodKey: run.period.periodKey,
      actorUserId: capabilities.userId,
    }),
    getSessionOrganizationId(),
  ]);
  // A posted run still inside "Keep posted payroll" can't be deleted.
  const retained =
    organizationId && isPayRunPosted(run.status)
      ? retentionBlocksDelete(run.period.periodEnd, (await getPayrollRetention(organizationId)).years, new Date().toISOString()) != null
      : false;
  const recordDeletionAllowed = organizationId
    ? (await isRecordDeletionAllowed(organizationId)) && !retained
    : false;
  const canManage = capabilities.can("payroll.manage");
  const backgroundJob = organizationId
    ? await getPayRunJob({ organizationId, payRunId: run.id, runUpdatedAt: new Date(run.updatedAt) })
    : null;
  const moves = organizationId
    ? await getPayRunMoves({
        organizationId,
        run: { id: run.id, status: run.status, createdById: run.createdById, approvedById: run.approvedById },
        viewer: { userId: capabilities.userId, employeeId: capabilities.employeeId, permissions: capabilities.permissions, canManage },
        recordDeletionAllowed,
        outOfDate: backgroundJob?.kind === "INPUTS_CHANGED",
      })
    : // No organisation in the session: nothing may move.
      payRunMoves({
        status: run.status,
        approvedById: run.approvedById,
        preparerUserIds: [],
        twoPerson: true,
        recordDeletionAllowed: false,
        viewer: { userId: capabilities.userId, canManage: false, onApproverRoute: false },
      });

  const approval =
    organizationId && (run.status === "DRAFT" || run.status === "APPROVED")
      ? await getPayRunApproval({ organizationId, run: { id: run.id, createdById: run.createdById }, viewerUserId: capabilities.userId })
      : null;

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

  // Pay engine step 4: one problem list (open duty forms are in it now).
  const problems = organizationId ? await getPayRunProblems({ organizationId, run, leftOut, dutyForms }) : [];

  const problemGroups = groupPayProblems(problems);
  const open = run.status === "DRAFT" || run.status === "APPROVED";
  const changeRows = open ? payRunChangeRows(run.netChanges.people, run.changeDigest) : [];
  const previous = organizationId ? await getPreviousRunTotals({ organizationId, run }) : null;

  return { run, chrome, paymentSummary, pendingExpenseCount, remittanceComplete, canManage, backgroundJob, moves, approval, leftOut, problems, problemGroups, open, changeRows, previous };
}

export type PayRunOverview = NonNullable<Awaited<ReturnType<typeof getPayRunOverview>>>;
