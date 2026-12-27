/** What the existing leave actions call. Keeps each request on one engine. */
import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { cancelWorkflow, recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { syncLeaveCover } from "@/src/modules/governance/services/leave-checks";
import type { Tx } from "@/src/modules/governance/services/shared";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";
import { chooseWorkflow, loadPublished } from "@/src/modules/governance/services/templates";

export const GOVERNED_MESSAGE = "This request is on the new approval process. Open it and use the buttons at its current stage.";

export async function chooseLeaveWorkflow(input: { organizationId: string; employeeId: string; category: string | null | undefined; leaveTypeId?: string | null }): Promise<{ ok: true; definitionId: string; acknowledges: boolean } | { ok: false; message: string }> {
  const [org, published] = await Promise.all([loadOrgSnapshot(input.organizationId), loadPublished(input.organizationId)]);
  const chosen = chooseWorkflow(org, published, input.employeeId, leaveRequestType(input.category, input.leaveTypeId), new Date());
  if (chosen.status !== "FOUND") return { ok: false, message: `${chosen.message} Ask HR to set one.` };
  return { ok: true, definitionId: chosen.definitionId, acknowledges: !chosen.graph.stages.some((s) => s.action === "APPROVE") };
}

export async function isGovernedLeave(leaveRequestId: string, db: Tx | typeof prisma = prisma): Promise<boolean> {
  return (await db.workflowInstance.count({ where: { subjectType: "LeaveRequest", subjectId: leaveRequestId, engineVersion: 2 } })) > 0;
}

export function cancelLeaveWorkflow(tx: Tx, leaveRequestId: string, actorUserId: string, comment: string | null): Promise<boolean> {
  return cancelWorkflow(tx, { subjectType: "LeaveRequest", subjectId: leaveRequestId, actorUserId, comment });
}

/** After a leave change is saved: cover, messages, and requests that now move. Never throws. */
export async function afterLeaveChange(input: { organizationId: string; leaveRequestId: string; actorUserId: string | null; awayChanged?: boolean }): Promise<void> {
  try {
    const { leaveMode } = await getWorkflowEngineSettings(input.organizationId);
    if (leaveMode !== "GOVERNANCE" && !(await isGovernedLeave(input.leaveRequestId))) return;
    await syncLeaveCover(input.leaveRequestId, { actorUserId: input.actorUserId });
    if (input.awayChanged) await recheckOpenWorkflows({ organizationId: input.organizationId, reason: "An officer's leave changed." });
  } catch (error) {
    console.error("[governance] follow-up after a leave change failed; the scheduler will retry:", error);
  }
  await deliverSoon(input.organizationId);
}
