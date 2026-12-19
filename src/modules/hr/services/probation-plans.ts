/**
 * How a probation is followed: who reviews it, when, and against what. HR
 * makes a plan by hand; none is ever made for somebody by the app. The
 * contract keeps the end of the probation, and the decision stays where it
 * was (`probation-decisions.ts`). Being on probation holds nothing else back.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import type { ProbationOutcome } from "@/src/modules/hr/lib/probation-decision";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { addDays, confirmNeedsReason, parseObjectives, planProblem, reviewProblem, REVIEW_RESULTS, type PlanInput, type ReviewInput, type ReviewResult } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { LifecycleActor, TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

type Tx = Prisma.TransactionClient;
const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const refuse = (message: string): TaskResult => ({ ok: false, message });
class Refused extends Error {}

/** Contracts whose probation can still be planned and reviewed. */
const live = (organizationId: string) => ({ isCurrent: true, status: "ACTIVE" as const, probationEndDate: { not: null }, ...probationUndecidedWhere, employee: { organizationId, AND: staffOnlyEmployeeWhere() } }) satisfies Prisma.EmploymentContractWhereInput;
const who = { select: { id: true, employeeNumber: true, firstName: true, lastName: true } } as const;

function log(tx: Tx, actor: LifecycleActor, contractId: string, action: string, description: string, before: Prisma.InputJsonObject | null, after: Prisma.InputJsonObject | null) {
  return recordAuditEvent(tx, { ...actor.audit, userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action, entityType: "EmploymentContract", entityId: contractId, description, oldValues: before, newValues: after });
}

async function attempt(run: () => Promise<TaskResult>): Promise<TaskResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refused) return refuse(error.message);
    if ((error as { code?: string }).code === "P2002") return refuse("Someone else has just made a plan for this probation. Refresh to see it.");
    throw error;
  }
}

/** Make or change the plan. Reviews already done are never touched. `seen` is null for a new plan. */
export async function saveProbationPlan(actor: LifecycleActor, input: PlanInput & { contractId: string; seen: string | null }): Promise<TaskResult> {
  return attempt(() => prisma.$transaction(async (tx) => {
    const contract = await tx.employmentContract.findFirst({ where: { id: input.contractId, ...live(actor.organizationId) }, select: { id: true, startDate: true, probationEndDate: true, employee: who, probationPlan: { include: { reviews: true } } } });
    if (!contract) throw new Refused("This contract has no probation waiting for a decision.");
    if (contract.employee.id === actor.employeeId) throw new Refused("This is your own probation, so someone else has to plan it.");
    const plan = contract.probationPlan;
    if ((plan?.updatedAt.toISOString() ?? null) !== input.seen) throw new Refused("The plan changed since you opened it. Refresh to see it.");
    const done = plan?.reviews.filter((r) => r.completedAt) ?? [];
    const open = input.reviews.filter((r) => !done.some((d) => d.id === r.id));
    const end = iso(contract.probationEndDate!);
    const problem = planProblem({ ...input, reviews: open.length || !done.length ? open : [{ id: null, label: "Done", dueOn: input.startsOn, needsAppraisal: false }] }, { startDate: iso(contract.startDate), probationEndDate: end });
    if (problem) throw new Refused(problem);
    const reviewer = await tx.user.findFirst({ where: { id: input.reviewerUserId, organizationId: actor.organizationId, isActive: true, employee: { is: staffOnlyEmployeeWhere() } }, select: { employeeId: true } });
    if (!reviewer) throw new Refused("Choose a current member of staff with a login to do the reviews.");
    if (reviewer.employeeId === contract.employee.id) throw new Refused("Nobody can review their own probation.");
    const data = { startsOn: at(input.startsOn), reviewerUserId: input.reviewerUserId, objectives: input.objectives, secondPerson: input.secondPerson, notes: input.notes || null };
    if (plan && (await tx.probationPlan.updateMany({ where: { id: plan.id, updatedAt: plan.updatedAt }, data: { ...data, updatedByUserId: actor.userId } })).count !== 1) throw new Refused("The plan changed since you opened it. Refresh to see it.");
    const saved = plan
      ? await tx.probationPlan.findUniqueOrThrow({ where: { id: plan.id } })
      : await tx.probationPlan.create({ data: { ...data, organizationId: actor.organizationId, employeeId: contract.employee.id, contractId: contract.id, createdByUserId: actor.userId } });
    const known = new Set(plan?.reviews.filter((r) => !r.completedAt).map((r) => r.id));
    const kept = open.filter((r) => r.id && known.has(r.id));
    await tx.probationReview.deleteMany({ where: { planId: saved.id, completedAt: null, id: { notIn: kept.map((r) => r.id!) } } });
    for (const r of open) {
      const values = { label: r.label, dueOn: at(r.dueOn), needsAppraisal: r.needsAppraisal };
      if (kept.includes(r)) await tx.probationReview.updateMany({ where: { id: r.id!, planId: saved.id, completedAt: null }, data: values });
      else await tx.probationReview.create({ data: { ...values, planId: saved.id } });
    }
    const shape = (p: { startsOn: Date; reviewerUserId: string; secondPerson: boolean; objectives: unknown }, reviews: { label: string; dueOn: string }[]): Prisma.InputJsonObject => ({ startsOn: iso(p.startsOn), reviewerUserId: p.reviewerUserId, secondPerson: p.secondPerson, objectives: parseObjectives(p.objectives), reviews });
    await log(tx, actor, contract.id, "PROBATION_PLAN", `${plan ? "Probation plan changed" : "Probation plan made"} for ${contract.employee.employeeNumber} — ${contract.employee.firstName} ${contract.employee.lastName}.`, plan ? shape(plan, plan.reviews.map((r) => ({ label: r.label, dueOn: iso(r.dueOn) }))) : null, shape(saved, [...done.map((r) => ({ label: r.label, dueOn: iso(r.dueOn) })), ...open.map((r) => ({ label: r.label, dueOn: r.dueOn }))]));
    return { ok: true, message: plan ? "Plan saved." : "Plan made. The reviews come up in the reviewer's To do when they are due." };
  }));
}

/** Save a review: by the person named in the plan, or by HR. */
export async function completeReview(actor: LifecycleActor & { isHr: boolean }, input: ReviewInput & { reviewId: string }): Promise<TaskResult> {
  let finished: { name: string; employeeId: string; contractId: string; createdBy: string } | null = null;
  const result = await attempt(() => prisma.$transaction(async (tx) => {
    const review = await tx.probationReview.findFirst({ where: { id: input.reviewId, plan: { organizationId: actor.organizationId } }, include: { plan: { include: { contract: { select: { id: true, employee: who } } } } } });
    if (!review || (review.plan.reviewerUserId !== actor.userId && !actor.isHr)) throw new Refused("We couldn't find this review. It may have been deleted — refresh the page.");
    const { plan } = review, { employee } = plan.contract;
    if (employee.id === actor.employeeId) throw new Refused("Nobody can review their own probation.");
    if (!(await tx.employmentContract.count({ where: { id: plan.contractId, ...live(actor.organizationId) } }))) throw new Refused("This probation has already been decided or has closed.");
    const objectives = parseObjectives(plan.objectives);
    const problem = reviewProblem(input, { objectives, needsAppraisal: review.needsAppraisal });
    if (problem) throw new Refused(problem);
    if (input.appraisalId && !(await tx.performanceAppraisal.count({ where: { id: input.appraisalId, employeeId: employee.id } }))) throw new Refused("We couldn't find this appraisal. It may have been deleted — refresh the page.");
    const { count } = await tx.probationReview.updateMany({
      where: { id: review.id, completedAt: null },
      data: {
        result: input.result, objectiveResults: objectives.map((text) => ({ text, result: input.objectives.find((o) => o.text === text)!.result })), comments: input.comments || null, recommendation: input.recommendation || null, reference: input.reference || null,
        appraisalId: input.appraisalId || null, completedAt: new Date(), completedByUserId: actor.userId,
      },
    });
    if (count !== 1) throw new Refused("This review has already been done.");
    // The comments stay on the review: the activity log has many readers.
    await log(tx, actor, plan.contractId, "PROBATION_REVIEW", `${review.label} done for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`, null, { reviewId: review.id, result: input.result, recommendation: input.recommendation || null });
    if (!(await tx.probationReview.count({ where: { planId: plan.id, completedAt: null } }))) finished = { name: `${employee.firstName} ${employee.lastName}`, employeeId: employee.id, contractId: plan.contractId, createdBy: plan.createdByUserId };
    return { ok: true, message: `Saved: ${REVIEW_RESULTS[input.result as ReviewResult].toLowerCase()}.` };
  }));
  const last = finished as { name: string; employeeId: string; contractId: string; createdBy: string } | null;
  if (result.ok && last && last.createdBy !== actor.userId) {
    await createSystemNotification({ title: "Probation reviews are done", message: `Every planned review for ${last.name} is done. The decision can be recorded.`, moduleKey: "hr", actionUrl: `/people/employees/${last.employeeId}/contracts/${last.contractId}/probation`, relatedType: "EmploymentContract", relatedId: last.contractId, recipients: [{ userId: last.createdBy, sendEmail: false }] }).catch((error) => console.error("[probation] HR was not told:", error));
  }
  return result;
}

/** HR sends a review back to be done again. What it said stays in the activity log. */
export async function reopenReview(actor: LifecycleActor, input: { reviewId: string; reason: string }): Promise<TaskResult> {
  if (input.reason.length < 5) return refuse("Give the reason.");
  return attempt(() => prisma.$transaction(async (tx) => {
    const review = await tx.probationReview.findFirst({ where: { id: input.reviewId, completedAt: { not: null }, plan: { organizationId: actor.organizationId, contract: live(actor.organizationId) } }, include: { plan: { select: { contractId: true, employeeId: true } } } });
    if (!review) throw new Refused("That review can't be opened again.");
    if (review.plan.employeeId === actor.employeeId) throw new Refused("This is your own probation, so someone else has to do it.");
    const { count } = await tx.probationReview.updateMany({ where: { id: review.id, completedAt: review.completedAt }, data: { result: null, objectiveResults: [], comments: null, recommendation: null, reference: null, appraisalId: null, completedAt: null, completedByUserId: null } });
    if (count !== 1) throw new Refused("Someone else has just changed this review.");
    await log(tx, actor, review.plan.contractId, "PROBATION_REVIEW_REOPEN", `${review.label} was opened again. ${input.reason}`, { reviewId: review.id, result: review.result, comments: review.comments, recommendation: review.recommendation, completedByUserId: review.completedByUserId, completedAt: review.completedAt!.toISOString() }, null);
    return { ok: true, message: "Opened again. It is back in the reviewer's To do." };
  }));
}

/** What the plan asks of the decision. No plan, nothing asked. */
export async function planStopsDecision(contractId: string, input: { userId: string | null; outcome: ProbationOutcome; reason: string }): Promise<{ message: string; field?: string } | null> {
  const plan = await prisma.probationPlan.findUnique({ where: { contractId }, include: { reviews: { select: { completedAt: true, completedByUserId: true } } } });
  if (!plan) return null;
  const reviewers = new Set([plan.reviewerUserId, ...plan.reviews.flatMap((r) => r.completedByUserId ?? [])]);
  if (plan.secondPerson && input.userId && reviewers.has(input.userId)) return { message: "You reviewed this probation, and the plan says someone else has to record the decision." };
  const message = input.outcome === "CONFIRM" ? confirmNeedsReason(plan.reviews.filter((r) => !r.completedAt).length, input.reason) : null;
  return message ? { message, field: "reason" } : null;
}

/** A longer probation gets one more review, two weeks before its new end. */
export async function reviewAfterExtension(tx: Tx, contractId: string, decisionId: string, newEnd: string, today: string): Promise<void> {
  const plan = await tx.probationPlan.findUnique({ where: { contractId }, select: { id: true } });
  if (!plan) return;
  const due = addDays(newEnd, -14);
  await tx.probationReview.create({ data: { planId: plan.id, decisionId, label: "Review after the extension", dueOn: at(due > today ? due : newEnd) } });
}
