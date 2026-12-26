import {
  isOnPayrollApproverRoute,
  payRunApprovers,
  payRunPreparers,
  payrollTwoPersonRule,
} from "@/src/modules/approvals/services/payroll-approval-guard";
import { payRunBusyReason } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import { payRunMoves, type PayRunApproval, type PayRunMoves } from "@/src/modules/payroll/lib/pay-run-moves";

/**
 * Server side of the Pay engine's move rules: gathers the Approval policy,
 * who prepared the run and whether the viewer is on the approval route,
 * then asks payRunMoves. The page and the actions use the same answer.
 */
export async function getPayRunMoves(input: {
  organizationId: string;
  run: { id: string; status: string; createdById: string | null; approvedById: string | null };
  viewer: { userId: string; employeeId: string | null; permissions: readonly string[]; canManage: boolean };
  recordDeletionAllowed: boolean;
  /** Step 3: pay data changed since the run was approved. */
  outOfDate?: boolean;
}): Promise<PayRunMoves> {
  const [busy, twoPerson, preparerUserIds, onApproverRoute] = await Promise.all([
    payRunBusyReason({ organizationId: input.organizationId, payRunId: input.run.id }),
    payrollTwoPersonRule(input.organizationId),
    payRunPreparers(input.run),
    isOnPayrollApproverRoute({ organizationId: input.organizationId, processKey: "payroll:run", actor: input.viewer }),
  ]);
  return payRunMoves({
    status: input.run.status,
    approvedById: input.run.approvedById,
    preparerUserIds,
    twoPerson,
    recordDeletionAllowed: input.recordDeletionAllowed,
    busy,
    outOfDate: input.outOfDate ?? false,
    viewer: { userId: input.viewer.userId, canManage: input.viewer.canManage, onApproverRoute },
  });
}

/**
 * Before posting: who can approve this run, and whether the viewer would
 * lose the right to approve it by pressing Calculate all.
 */
export async function getPayRunApproval(input: {
  organizationId: string;
  run: { id: string; createdById: string | null };
  viewerUserId: string;
}): Promise<PayRunApproval> {
  const [twoPerson, preparerUserIds] = await Promise.all([payrollTwoPersonRule(input.organizationId), payRunPreparers(input.run)]);
  const approvers = await payRunApprovers({ organizationId: input.organizationId, preparerUserIds });
  return {
    names: approvers.filter((user) => user.id !== input.viewerUserId).map((user) => `${user.firstName} ${user.lastName}`),
    twoPerson,
    calculatingGivesItUp: twoPerson && approvers.some((user) => user.id === input.viewerUserId),
  };
}
