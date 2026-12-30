/**
 * Extended sick leave, step 4: deciding the pay class of extended sick days.
 *
 * HR (leave.medical.view) proposes periods. Within the policy they go through
 * the workflow for `leave.sick.classify`; outside it, through
 * `leave.sick.exception` with a reason. With no workflow chosen, a decision
 * within the policy is applied at once in the HR officer's name, and an
 * exception is refused. A decision from an outside authority is recorded by HR
 * with who decided, their reference and the date, and applied at once.
 *
 * An applied decision replaces the decided periods it touches (never deleted).
 * Payroll reads the decided periods (step 5).
 */
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { ownWorkflow } from "@/src/modules/governance/services/leave-change";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { checkDecisionPeriods, isWithinPolicy, type DecisionPeriod } from "@/src/modules/hr/lib/sick-decision-rules";
import { applyDecision, loadCaseDecisionContext, SICK_DECISION, SickDecisionRefusal } from "@/src/modules/hr/services/sick-decision-subject";
export const CLASSIFY_TYPE = "leave.sick.classify";
export const EXCEPTION_TYPE = "leave.sick.exception";
export const MEDICAL_PERMISSION = "leave.medical.view";

const TX = { maxWait: 10_000, timeout: 30_000 };

export type ProposeDecisionInput = {
  caseId: string;
  periods: DecisionPeriod[];
  reason: string | null;
  /** A decision already made by an outside authority, recorded by HR. */
  outside?: { name: string; reference: string | null; decidedOn: Date | null } | null;
  now?: Date;
};

export async function proposeSickDecision(actor: Actor, input: ProposeDecisionInput): Promise<Result<{ decisionId: string; applied: boolean }>> {
  const now = input.now ?? new Date();
  const context = await loadCaseDecisionContext(prisma, actor.organizationId, input.caseId);
  if (!context) return refuse("We couldn't find this sick leave case. Refresh the page.");
  if (context.sickCase.status === "CLOSED") return refuse("This case is closed. Reopen it first.");
  const active = new Set(context.classes.filter((c) => c.isActive).map((c) => c.id));
  const problem = checkDecisionPeriods(input.periods, context.ranges, active);
  if (problem) return refuse(problem);
  const reason = input.reason?.trim() || null;
  const outside = input.outside ?? null;
  const exception = !isWithinPolicy(input.periods, context.proposed);
  if (outside) {
    if (!outside.name.trim()) return refuse("Say who made the decision.");
    if (!outside.decidedOn) return refuse("Give the date of the decision.");
    if (outside.decidedOn.getTime() > now.getTime()) return refuse("The decision date can't be in the future.");
  } else if (exception && !reason) {
    return refuse("This is outside the policy, so give a reason.");
  }

  const kind = outside ? "OUTSIDE" : exception ? "EXCEPTION" : "CLASSIFY";
  const requestType = kind === "EXCEPTION" ? EXCEPTION_TYPE : CLASSIFY_TYPE;
  let workflow: Awaited<ReturnType<typeof ownWorkflow>> = null;
  if (!outside && (await isGovernanceLive(actor.organizationId))) {
    const [org, published] = await Promise.all([loadOrgSnapshot(actor.organizationId), loadPublished(actor.organizationId)]);
    workflow = ownWorkflow(org, published, context.sickCase.employeeId, requestType, now);
    if (workflow && workflow.status !== "FOUND") return refuse(`${workflow.message} Fix it in Settings → Approvals.`);
  }
  if (kind === "EXCEPTION" && !workflow) return refuse("Decisions outside the policy need a workflow. Choose one for “Sick leave exceptions” in Settings → Approvals first.");

  let result: { decisionId: string; applied: boolean };
  try {
    result = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "sick-case", input.caseId);
      const waiting = await tx.sickCaseDecision.findFirst({ where: { caseId: input.caseId, status: "PENDING" }, select: { id: true } });
      if (waiting) throw new WorkflowRefusal("A decision on this case is already waiting. Wait for it, or withdraw it first.");
      const row = await tx.sickCaseDecision.create({
        data: {
          organizationId: actor.organizationId,
          caseId: input.caseId,
          employeeId: context.sickCase.employeeId,
          kind,
          periods: input.periods as never,
          reason,
          authorityName: outside?.name.trim() ?? null,
          authorityReference: outside?.reference?.trim() || null,
          authorityDecidedOn: outside?.decidedOn ?? null,
          requestType,
          requestedByUserId: actor.userId,
          createdAt: now,
        },
      });
      await tx.auditEvent.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          moduleKey: "hr",
          action: "CREATE",
          entityType: SICK_DECISION,
          entityId: row.id,
          description: outside ? `Recorded an outside decision on sick leave case ${context.sickCase.caseNumber}.` : `Asked for a sick leave decision on case ${context.sickCase.caseNumber}.`,
          newValues: { kind, periods: input.periods as never, reason, authority: outside ? { name: outside.name, reference: outside.reference, decidedOn: outside.decidedOn?.toISOString() ?? null } : null },
          ...actor.audit,
        },
      });
      if (workflow?.status === "FOUND") {
        await startWorkflow(tx, { subjectType: SICK_DECISION, subjectId: row.id, definitionId: workflow.definitionId, startedByUserId: actor.userId, now });
        const after = await tx.sickCaseDecision.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } });
        return { decisionId: row.id, applied: after.status === "APPLIED" };
      }
      await applyDecision(tx, row.id, actor.userId, now);
      return { decisionId: row.id, applied: true };
    }, TX);
  } catch (error) {
    if (error instanceof WorkflowRefusal || error instanceof SickDecisionRefusal) return refuse(error.message);
    throw error;
  }
  await deliverSoon(actor.organizationId);
  return { ok: true, ...result, message: result.applied ? "Decided. The next payslip uses it." : "Sent for approval." };
}

export async function withdrawSickDecision(actor: Actor, decisionId: string): Promise<Result> {
  const done = await prisma.$transaction(async (tx) => {
    const row = await tx.sickCaseDecision.findFirst({ where: { id: decisionId, organizationId: actor.organizationId, status: "PENDING" }, select: { id: true, caseId: true } });
    if (!row) return false;
    await cancelWorkflow(tx, { subjectType: SICK_DECISION, subjectId: row.id, actorUserId: actor.userId, comment: null });
    // cancelWorkflow closes it through apply(); one with no workflow left is closed here.
    await tx.sickCaseDecision.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", closedAt: new Date() } });
    await tx.auditEvent.create({ data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CANCEL", entityType: SICK_DECISION, entityId: row.id, description: "Withdrew a sick leave decision.", ...actor.audit } });
    return true;
  }, TX);
  if (!done) return refuse("It is no longer waiting. Refresh to see the result.");
  await deliverSoon(actor.organizationId);
  return { ok: true, message: "Withdrawn." };
}


export { SICK_DECISION };
