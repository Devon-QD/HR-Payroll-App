/** Starting, drafting, cancelling and appealing appraisals that run on a Workflow Studio route. */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { checkQueryReason } from "@/src/modules/appraisals/lib/appraisal-flow";
import { appealProblem, APPEAL_REQUEST_TYPE, appraisalRequestType, appraisalWorkflowProblem, partOf } from "@/src/modules/appraisals/lib/appraisal-governed";
import { APPEAL, APPRAISAL } from "@/src/modules/appraisals/services/appraisal-subject";
import { finalsProblem, loadForWork, obj, ratingsProblem, readFinals, readRatings, reviewRatings, tellHrOfDispute, words, writeFinals, writeRatings } from "@/src/modules/appraisals/services/appraisal-work";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { listGovernedTasks } from "@/src/modules/governance/data/my-tasks";
import type { OrgSnapshot, WorkflowGraph } from "@/src/modules/governance/lib/model";
import { cancelWorkflow, recheckWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { ownWorkflow } from "@/src/modules/governance/services/leave-change";
import { loadForRoutes } from "@/src/modules/governance/services/impact";
import { audit, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { chooseWorkflow, loadPublished, type PublishedTemplates } from "@/src/modules/governance/services/templates";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

type Tx = Prisma.TransactionClient;
const GONE = "We couldn't find this appraisal. It may have been deleted — refresh the page.";

export const appraisalsAreGoverned = async (organizationId: string) => (await getWorkflowEngineSettings(organizationId)).appraisalMode === "GOVERNANCE";

export type PlannedStart = { org: OrgSnapshot; definitions: Map<string, string> };

/** The workflow each person would get. Refuses when anyone has none: nobody is left out without being told. */
export async function planStarts(organizationId: string, people: { id: string; name: string }[], kind: string | null, now = new Date()): Promise<Result<PlannedStart>> {
  const { org, published } = await loadForRoutes(organizationId);
  const type = appraisalRequestType(kind), definitions = new Map<string, string>(), without: string[] = [];
  for (const p of people) {
    const chosen = chooseWorkflow(org, published, p.id, type, now);
    if (chosen.status !== "FOUND") { without.push(p.name); continue; }
    const problem = appraisalWorkflowProblem(chosen.graph);
    if (problem) return refuse(`The workflow "${chosen.name}" ${problem}. Correct it in Workflow Studio first.`);
    definitions.set(p.id, chosen.definitionId);
  }
  if (without.length) return refuse(`${without.slice(0, 5).join(", ")}${without.length > 5 ? ` and ${without.length - 5} more` : ""} ${without.length === 1 ? "has" : "have"} no appraisal workflow. Choose one in Workflow Studio first.`);
  return { ok: true, message: "", org, definitions };
}

/** Sending out a round gives HR no part in the appraisals, so whoever sent it may still review them. */
export const startAppraisal = (tx: Tx, input: { appraisalId: string; definitionId: string; org: OrgSnapshot; startedByUserId: string; now?: Date }) =>
  startWorkflow(tx, { subjectType: APPRAISAL, subjectId: input.appraisalId, definitionId: input.definitionId, org: input.org, startedByUserId: input.startedByUserId, initiatorUserId: null, now: input.now });

type Drafter = { userId: string; organizationId: string; permissions: readonly string[] };

/** Keep what someone has typed so far. Nobody else sees it, and the stage stays open. */
export async function saveDraft(who: Drafter, input: { appraisalId: string; taskId: string; work: unknown; expected: string | null }): Promise<Result<{ updatedAt: string }> & { fields?: Record<string, string> }> {
  const mine = (await listGovernedTasks(who, "mine", [input.appraisalId])).find((t) => t.taskId === input.taskId && t.subjectType === APPRAISAL);
  if (!mine) return refuse("This stage is no longer waiting for you. Reload the page.");
  return prisma.$transaction(async (tx): Promise<Result<{ updatedAt: string }> & { fields?: Record<string, string> }> => {
    // The same lock the engine takes, so a draft never lands after the stage was finished.
    await tx.$queryRaw`SELECT "id" FROM "core"."workflow_instances" WHERE "id" = ${mine.instanceId} FOR UPDATE`;
    const task = await tx.workflowTask.findFirst({ where: { id: input.taskId, status: "PENDING", instance: { organizationId: who.organizationId, subjectType: APPRAISAL, subjectId: input.appraisalId } }, include: { instance: { select: { definition: { select: { graph: true } } } } } });
    const a = task && (await loadForWork(tx, input.appraisalId));
    const graph = task?.instance.definition.graph as unknown as WorkflowGraph | undefined;
    const stage = graph?.stages.find((s) => s.key === task?.stageKey);
    if (!a || !graph || !stage) return refuse("This stage is no longer waiting for you. Reload the page.");
    const w = obj(input.work), now = new Date();
    const part = partOf(stage, graph, task.assigneeUserId, { supervisorUserId: a.supervisorUserId, unanswered: a.queryRaisedAt != null && a.queryAnsweredAt == null });
    const touch = async (data: Prisma.PerformanceAppraisalUncheckedUpdateInput = {}) => { await tx.performanceAppraisal.update({ where: { id: a.id }, data: { ...data, updatedAt: now } }); return { ok: true as const, message: "Draft saved. Nobody else can see it until you submit.", updatedAt: now.toISOString() }; };
    if (part === "SELF" || part === "SUPERVISOR" || part === "REVIEWER") {
      const entries = readRatings(a, w.ratings), problem = ratingsProblem(a, entries, false);
      if (problem) return { ...refuse(problem.refusal), fields: problem.fields };
      if (part !== "REVIEWER") await writeRatings(tx, part === "SELF" ? "employee" : "supervisor", entries);
      else {
        const data = { ratings: reviewRatings(entries), comment: words(w.comment) || null, stageName: stage.name };
        await tx.appraisalReview.upsert({ where: { appraisalId_stageKey_reviewerUserId: { appraisalId: a.id, stageKey: stage.key, reviewerUserId: who.userId } }, update: data, create: { appraisalId: a.id, stageKey: stage.key, reviewerUserId: who.userId, ...data } });
      }
      return touch();
    }
    if (part === "FINALS") {
      // An officer and their cover can both have this open.
      if (input.expected && input.expected !== a.updatedAt.toISOString()) return refuse("Someone else changed this appraisal a moment ago. Reload the page and try again.");
      const finals = readFinals(a.criteria, w.finals), problem = finalsProblem(finals, false);
      if (problem) return { ...refuse(problem.refusal), fields: problem.fields };
      await writeFinals(tx, finals);
      return touch(task.assigneeUserId && task.assigneeUserId === a.supervisorUserId ? { supervisorComments: words(w.supervisorComments) || null, developmentPlan: words(w.developmentPlan) || null, nextPeriodGoals: words(w.nextPeriodGoals) || null } : {});
    }
    return refuse("There is no draft for this stage.");
  });
}

/** HR names the supervisor, for this appraisal only. Stages already finished are not touched. */
export async function changeSupervisor(actor: Actor, input: { appraisalId: string; supervisorUserId: string; reason: string }): Promise<Result> {
  const saved = await prisma.$transaction(async (tx) => {
    const a = await tx.performanceAppraisal.findFirst({ where: { id: input.appraisalId, governed: true, employee: { organizationId: actor.organizationId } }, select: { supervisorUserId: true, stage: true, supervisorSubmittedAt: true } });
    if (!a || a.stage === "APPROVED" || a.stage === "CANCELLED") return refuse("This appraisal is finished.");
    // A new supervisor rates from scratch.
    if (!a.supervisorSubmittedAt) await tx.performanceAppraisalCriterion.updateMany({ where: { appraisalId: input.appraisalId }, data: { supervisorRating: null, supervisorComments: null } });
    await tx.performanceAppraisal.update({ where: { id: input.appraisalId }, data: { supervisorUserId: input.supervisorUserId, supervisorSource: "HR_OVERRIDE", supervisorOverrideReason: input.reason } });
    await audit(tx, actor, { action: "appraisal.supervisor_changed", entityType: APPRAISAL, entityId: input.appraisalId, description: `Changed the supervisor of an appraisal. Reason: ${input.reason}`, before: { supervisorUserId: a.supervisorUserId }, after: { supervisorUserId: input.supervisorUserId } });
    return { ok: true as const, message: "Supervisor changed." };
  });
  if (!saved.ok) return saved;
  const instance = await prisma.workflowInstance.findFirst({ where: { subjectType: APPRAISAL, subjectId: input.appraisalId, engineVersion: 2 }, select: { id: true } });
  if (instance) await recheckWorkflow(instance.id, { force: true, actorUserId: actor.userId, reason: `HR changed the supervisor. ${input.reason}` });
  return saved;
}

export async function cancelGoverned(actor: Actor, input: { appraisalId: string; reason: string; title: string }): Promise<Result> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const closed = await tx.performanceAppraisal.updateMany({ where: { id: input.appraisalId, governed: true, employee: { organizationId: actor.organizationId }, stage: { notIn: ["APPROVED", "CANCELLED"] } }, data: { stage: "CANCELLED", status: "CANCELLED", cancelledAt: now, cancelReason: input.reason } });
    if (closed.count !== 1) return refuse("This appraisal is already finished.");
    await cancelWorkflow(tx, { subjectType: APPRAISAL, subjectId: input.appraisalId, actorUserId: actor.userId, comment: input.reason, now, message: { title: `Appraisal cancelled: ${input.title}`, message: "HR cancelled this appraisal. Nothing more is needed from you.", severity: "INFORMATION" } });
    await audit(tx, actor, { action: "appraisal.cancelled", entityType: APPRAISAL, entityId: input.appraisalId, description: `Cancelled an appraisal. Reason: ${input.reason}` });
    return { ok: true, message: "Appraisal cancelled." };
  });
}

/** Its workflow, with every signature on it, goes when the appraisal itself is deleted. */
export async function removeAppraisalWorkflows(tx: Tx, appraisalIds: string[]) {
  if (!appraisalIds.length) return;
  const appeals = await tx.appraisalAppeal.findMany({ where: { appraisalId: { in: appraisalIds } }, select: { id: true } });
  await tx.workflowInstance.deleteMany({ where: { OR: [{ subjectType: APPRAISAL, subjectId: { in: appraisalIds } }, { subjectType: APPEAL, subjectId: { in: appeals.map((a) => a.id) } }] } });
}

// ---------------------------------------------------------------- appeals

/** Whether an appeal has a route for this person. Appeals are not offered without one. */
export async function appealWorkflow(organizationId: string, employeeId: string, now = new Date(), loaded?: { org: OrgSnapshot; published: PublishedTemplates }) {
  const { org, published } = loaded ?? { org: await loadOrgSnapshot(organizationId), published: await loadPublished(organizationId) };
  return ownWorkflow(org, published, employeeId, APPEAL_REQUEST_TYPE, now);
}

export async function makeAppeal(actor: Actor & { employeeId: string | null }, input: { appraisalId: string; reason: string; now?: Date }): Promise<Result<{ appealId: string }>> {
  const now = input.now ?? new Date(), reason = input.reason.trim();
  const a = await prisma.performanceAppraisal.findFirst({ where: { id: input.appraisalId, employee: { organizationId: actor.organizationId } }, select: { id: true, employeeId: true, stage: true, appealUntil: true, appeals: { select: { status: true } } } });
  if (!a || !actor.employeeId || a.employeeId !== actor.employeeId) return refuse(GONE);
  const problem = appealProblem(a, now) ?? checkQueryReason(reason)?.replace("the query", "why you appeal") ?? null;
  if (problem) return refuse(problem);
  const chosen = await appealWorkflow(actor.organizationId, a.employeeId, now);
  if (!chosen) return refuse("Appeals are not set up yet. Speak to HR.");
  if (chosen.status !== "FOUND") return refuse(chosen.message);
  try {
    return await prisma.$transaction(async (tx) => {
      const appeal = await tx.appraisalAppeal.create({ data: { organizationId: actor.organizationId, appraisalId: a.id, employeeId: a.employeeId, reason } });
      const who = await tx.employee.findUniqueOrThrow({ where: { id: a.employeeId }, select: { firstName: true, lastName: true } });
      await tellHrOfDispute(tx, { id: a.id, organizationId: actor.organizationId, employeeName: `${who.firstName} ${who.lastName}`, employeeUserId: actor.userId }, "APPEALED", appeal.id);
      await startWorkflow(tx, { subjectType: APPEAL, subjectId: appeal.id, definitionId: chosen.definitionId, startedByUserId: actor.userId, now });
      await audit(tx, actor, { action: "appraisal.appealed", entityType: APPRAISAL, entityId: a.id, description: "Appealed a finished appraisal." });
      return { ok: true as const, message: "Your appeal was sent. Nobody who took part in the appraisal can decide it.", appealId: appeal.id };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (error instanceof WorkflowRefusal) return refuse(error.message);
    if (isUniqueConstraintError(error)) return refuse("Your appeal is already waiting for a decision.");
    throw error;
  }
}

export async function withdrawAppeal(actor: Actor & { employeeId: string | null }, appealId: string): Promise<Result<{ appraisalId: string }>> {
  return prisma.$transaction(async (tx) => {
    const appeal = await tx.appraisalAppeal.findFirst({ where: { id: appealId, organizationId: actor.organizationId, employeeId: actor.employeeId ?? "-" } });
    if (!appeal) return refuse("We couldn't find this appeal.");
    const now = new Date();
    const closed = await tx.appraisalAppeal.updateMany({ where: { id: appealId, status: "PENDING" }, data: { status: "WITHDRAWN", decidedAt: now, decidedByUserId: actor.userId } });
    if (closed.count !== 1) return refuse("This appeal was already decided.");
    await cancelWorkflow(tx, { subjectType: APPEAL, subjectId: appealId, actorUserId: actor.userId, comment: null, now });
    await audit(tx, actor, { action: "appraisal.appeal_withdrawn", entityType: APPRAISAL, entityId: appeal.appraisalId, description: "Withdrew an appeal." });
    return { ok: true, message: "Appeal withdrawn.", appraisalId: appeal.appraisalId };
  });
}
