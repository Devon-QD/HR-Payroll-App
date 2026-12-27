/** Asking to cancel leave, change its dates, or confirm a return. */
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { resolveRule, subjectScope } from "@/src/modules/governance/lib/rules";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { afterLeaveChange } from "@/src/modules/governance/services/leave-entry";
import { beforeOf, CHANGE_REQUEST_TYPE, LEAVE_CHANGE, overlapping, type ChangeKind, type ChangePlan } from "@/src/modules/governance/services/leave-change-subject";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { chooseWorkflow, loadPublished, type ChosenWorkflow, type PublishedTemplates } from "@/src/modules/governance/services/templates";
import { validateContractLeaveRequest } from "@/src/modules/hr/services/validate-contract-leave-request";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

/** `requestType` decides which officers answer: the leave type's own, unless changes have their own workflow. */
export type ChangeWorkflow = ChosenWorkflow & { requestType: string };

/** The workflow set for exactly this request type, never a wider one. Null = none is set. */
export function ownWorkflow(org: OrgSnapshot, published: PublishedTemplates, employeeId: string, type: string, at: Date): ChosenWorkflow | null {
  const only = { ...org, rules: org.rules.filter((r) => r.contextCode === type) };
  // A rule that names an unpublished workflow is reported, never passed over.
  const own = resolveRule(only, { kind: "WORKFLOW", contextCode: type, scope: subjectScope(org, employeeId), at });
  return own.status === "NONE" ? null : chooseWorkflow(only, published, employeeId, type, at);
}

/**
 * The workflow for this kind of change. Null = the organisation set none, so
 * cancelling and returning work as they always have, without a workflow. A
 * change of dates always needs agreement: with no workflow of its own it goes
 * through the one for that leave type.
 */
export async function changeWorkflow(input: { organizationId: string; employeeId: string; category: string | null | undefined; leaveTypeId?: string | null; kind: ChangeKind; now?: Date }): Promise<ChangeWorkflow | null> {
  if ((await getWorkflowEngineSettings(input.organizationId)).leaveMode !== "GOVERNANCE") return null;
  const [org, published] = await Promise.all([loadOrgSnapshot(input.organizationId), loadPublished(input.organizationId)]);
  const at = input.now ?? new Date();
  const type = CHANGE_REQUEST_TYPE[input.kind];
  const own = ownWorkflow(org, published, input.employeeId, type, at);
  if (own) return { ...own, requestType: type };
  if (input.kind !== "DATES") return null;
  const usual = leaveRequestType(input.category, input.leaveTypeId);
  return { ...chooseWorkflow(org, published, input.employeeId, usual, at), requestType: usual };
}

export async function askForLeaveChange(actor: Actor, input: { leaveRequestId: string; kind: ChangeKind; workflow: ChangeWorkflow; from?: Date | null; to?: Date | null; reason: string | null; now?: Date }): Promise<Result<{ changeId: string }>> {
  const now = input.now ?? new Date();
  if (input.workflow.status !== "FOUND") return refuse(input.workflow.message);
  const { definitionId } = input.workflow;
  const r = await prisma.leaveRequest.findFirst({ where: { id: input.leaveRequestId, organizationId: actor.organizationId }, include: { employee: { select: { user: { select: { id: true } } } } } });
  if (!r) return refuse("We couldn't find this leave request. It may have been deleted — refresh the page.");
  if (input.kind === "CANCEL" ? r.status !== "APPROVED" : r.status !== "APPROVED" && r.status !== "RECEIVED") return refuse("Only leave that is approved or recorded can be changed.");

  let dates: { newStartDate: Date; newEndDate: Date; newQuantity: Prisma.Decimal; plan: Prisma.InputJsonValue } | null = null;
  if (input.kind === "DATES") {
    const { from, to } = input;
    if (!from || !to || to < from) return refuse("Check the new first and last day.");
    if (from.getTime() === r.startDate.getTime() && to.getTime() === r.endDate.getTime()) return refuse("These are the dates it already has.");
    const today = new Date(`${todayIsoDate()}T00:00:00.000Z`);
    if (r.startDate < today && from.getTime() !== r.startDate.getTime()) return refuse("This leave has started, so only its last day can change.");
    if (from < today && from.getTime() !== r.startDate.getTime()) return refuse("The new first day cannot be in the past.");
    try {
      const v = await validateContractLeaveRequest({
        employeeId: r.employeeId, contractId: r.contractId, leaveTypeId: r.leaveTypeId, startDate: from, endDate: to,
        // Notice was given for the first day already, unless that day moves.
        skipNotice: from.getTime() === r.startDate.getTime(),
        actorUserId: actor.userId,
        // Same first day, earlier last day: days only go back, never refused for timing.
        approved: { startDate: r.startDate, endDate: r.endDate },
        givesBack: { leaveBalanceId: r.leaveBalanceId, quantity: balanceQuantity(r), vacationSliceQuantity: r.vacationSliceQuantity },
        requestId: r.id,
      });
      const plan: ChangePlan = { evaluation: v.evaluation, requestType: input.workflow.requestType, leaveBalanceId: v.leaveBalanceId, vacationSliceQuantity: v.vacationSliceQuantity?.toString() ?? null, vacationLeaveBalanceId: v.vacationLeaveBalanceId, linkedLeaveTypeId: v.linkedLeaveTypeId, ownBalanceQuantity: v.ownBalanceQuantity?.toString() ?? null, extendedQuantity: v.sick?.extendedQuantity?.toString() ?? null, extendedFrom: v.sick?.extendedFrom?.toISOString() ?? null, days: v.days.map((d) => ({ leaveDate: d.leaveDate.toISOString(), quantity: d.quantity.toString(), isWorkingDay: d.isWorkingDay, isPublicHoliday: d.isPublicHoliday, portion: d.portion ?? null })) };
      dates = { newStartDate: from, newEndDate: to, newQuantity: v.requestedQuantity, plan: plan as unknown as Prisma.InputJsonValue };
    } catch (error) {
      return refuse(error instanceof Error ? error.message : "The new dates could not be checked.");
    }
  }

  let outcome: string | null = null;
  let changeId: string;
  try {
    changeId = await prisma.$transaction(async (tx) => {
      if (dates) {
        const clash = await overlapping(tx, r.employeeId, r.id, dates.newStartDate, dates.newEndDate, r.employee.user?.id === actor.userId);
        if (clash) throw new WorkflowRefusal(clash);
      }
      const row = await tx.leaveChangeRequest.create({ data: { organizationId: r.organizationId, leaveRequestId: r.id, kind: input.kind, reason: input.reason, before: beforeOf(r), requestedByUserId: actor.userId, ...(dates ?? {}) } });
      const started = await startWorkflow(tx, { subjectType: LEAVE_CHANGE, subjectId: row.id, definitionId, startedByUserId: actor.userId, now });
      outcome = started.outcome;
      await tx.auditEvent.create({ data: { userId: actor.userId, organizationId: r.organizationId, moduleKey: "hr", action: "REQUEST_CHANGE", entityType: "LeaveRequest", entityId: r.id, description: `Asked to ${input.kind === "CANCEL" ? "cancel" : input.kind === "DATES" ? "change the dates of" : "confirm the return from"} leave request ${r.requestNumber ?? ""}.`, oldValues: beforeOf(r), newValues: { changeId: row.id, from: dates?.newStartDate.toISOString() ?? null, to: dates?.newEndDate.toISOString() ?? null, reason: input.reason }, ...actor.audit } });
      return row.id;
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (error instanceof WorkflowRefusal) return refuse(error.message);
    if ((error as { code?: string }).code === "P2002") return refuse("A change to this leave is already waiting. Withdraw it first.");
    throw error;
  }
  await afterLeaveChange({ organizationId: r.organizationId, leaveRequestId: r.id, actorUserId: actor.userId, awayChanged: outcome != null });
  return { ok: true, changeId, message: outcome ? "Done." : "Sent for approval. Your leave stays as it is until this is agreed." };
}

/** Withdraw the waiting change. Also used when the leave itself goes away. */
export async function withdrawPendingChange(tx: Prisma.TransactionClient, leaveRequestId: string, actorUserId: string, comment: string | null): Promise<boolean> {
  const row = await tx.leaveChangeRequest.findFirst({ where: { leaveRequestId, status: "PENDING" }, select: { id: true } });
  if (!row) return false;
  await cancelWorkflow(tx, { subjectType: LEAVE_CHANGE, subjectId: row.id, actorUserId, comment });
  await tx.leaveChangeRequest.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", closedAt: new Date() } });
  return true;
}
