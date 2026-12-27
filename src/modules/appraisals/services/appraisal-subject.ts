/** Appraisals and appeals as requests the workflow engine can carry. */
import { Prisma } from "@/generated/prisma/client";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { checkQueryReason } from "@/src/modules/appraisals/lib/appraisal-flow";
import { APPEAL_REQUEST_TYPE, appraisalRequestType, isMainEvaluation, partOf, shortStage } from "@/src/modules/appraisals/lib/appraisal-governed";
import { finalsOf, finalsProblem, json, keepRevision, loadForWork, obj, ratingsProblem, readFinals, readRatings, reviewRatings, sameFinals, scoreOf, startFinals, tellHrOfDispute, words, writeFinals, writeRatings, type WorkRow } from "@/src/modules/appraisals/services/appraisal-work";
import type { Facts, Stage, WorkflowGraph } from "@/src/modules/governance/lib/model";
import type { StageWork, Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";
import { validateSignature } from "@/src/modules/signoff/lib/sign-off";

export const APPRAISAL = "PerformanceAppraisal";
export const APPEAL = "AppraisalAppeal";
const HR = "people.manage";
const GONE = { refusal: "We couldn't find this appraisal. It may have been deleted — refresh the page." };
const DAY = 86_400_000;

const num = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));
const unanswered = (a: { queryRaisedAt: Date | null; queryAnsweredAt: Date | null }) => a.queryRaisedAt != null && a.queryAnsweredAt == null;
const person = { select: { firstName: true, lastName: true, preferredName: true, middleName: true, organizationId: true, user: { select: { id: true } } } } as const;
const period = (a: { periodStart: Date; periodEnd: Date }) => `${formatDisplayDate(a.periodStart.toISOString().slice(0, 10))} to ${formatDisplayDate(a.periodEnd.toISOString().slice(0, 10))}`;

/** The employee's own part is finished, was passed over, or was never asked for. */
async function selfIsIn(tx: Tx, a: WorkRow, graph: WorkflowGraph, instanceId: string): Promise<boolean> {
  const own = graph.stages.filter((s) => s.action === "SELF_ASSESS").map((s) => s.key);
  if (a.employeeSubmittedAt || !own.length) return true;
  const last = await tx.workflowTask.findFirst({ where: { instanceId, stageKey: { in: own } }, orderBy: { sequence: "desc" }, select: { status: true } });
  return last?.status === "SKIPPED";
}

async function signature(tx: Tx, work: Record<string, unknown>, who: { employeeId: string } | { userId: string }) {
  const names = { firstName: true, lastName: true, preferredName: true, middleName: true } as const;
  const found = "employeeId" in who
    ? await tx.employee.findUnique({ where: { id: who.employeeId }, select: names })
    : await tx.user.findUnique({ where: { id: who.userId }, select: { firstName: true, lastName: true, employee: { select: names } } }).then((u) => (u ? (u.employee ?? { firstName: u.firstName, lastName: u.lastName, preferredName: null, middleName: null }) : null));
  if (!found) return { problem: "Your sign-in isn't linked to an employee record yet. Ask HR to link it for you.", name: "" };
  const name = words(work.typedName, 200);
  return { problem: validateSignature({ agreed: work.agreed === true, typedName: name, person: found }), name };
}

async function completeStage(tx: Tx, id: string, { stage, graph, task, actorUserId, work, now }: StageWork): ReturnType<NonNullable<WorkflowSubject["complete"]>> {
  const a = await loadForWork(tx, id);
  if (!a) return GONE;
  const w = obj(work);
  const part = partOf(stage, graph, task.assigneeUserId, { supervisorUserId: a.supervisorUserId, unanswered: unanswered(a) });
  const save = (data: Prisma.PerformanceAppraisalUncheckedUpdateInput) => tx.performanceAppraisal.update({ where: { id }, data });
  if (part !== "STAGE" && work == null) return { refusal: "Open the appraisal to do this stage." };

  if (part === "SELF" || part === "SUPERVISOR") {
    const entries = readRatings(a, w.ratings);
    const problem = ratingsProblem(a, entries, true);
    if (problem) return problem;
    await writeRatings(tx, part === "SELF" ? "employee" : "supervisor", entries);
    const saved = { ...a, ...(await save(part === "SELF" ? { employeeSubmittedAt: now } : { supervisorSubmittedAt: now, supervisorReviewedAt: now, supervisorUserId: a.supervisorUserId ?? actorUserId })) };
    if (!saved.supervisorSubmittedAt || !(await selfIsIn(tx, saved, graph, task.instanceId))) return {};
    const facts = await startFinals(tx, id);
    // Nobody sets the finals in this workflow, so these are final.
    if (!graph.stages.some((s) => s.action === "MODERATE")) await save({ finalisedAt: now, finalisedByUserId: actorUserId });
    return { facts };
  }
  if (part === "REVIEWER") {
    const entries = readRatings(a, w.ratings);
    const problem = ratingsProblem(a, entries, true);
    if (problem) return problem;
    const data = { ratings: reviewRatings(entries), comment: words(w.comment) || null, submittedAt: now, stageName: stage.name };
    await tx.appraisalReview.upsert({ where: { appraisalId_stageKey_reviewerUserId: { appraisalId: id, stageKey: stage.key, reviewerUserId: actorUserId } }, update: data, create: { appraisalId: id, stageKey: stage.key, reviewerUserId: actorUserId, ...data } });
    return {};
  }
  if (part === "FINALS" || part === "ANSWER") {
    if (!a.supervisorSubmittedAt) return { refusal: "The evaluation is not in yet." };
    const before = finalsOf(a.criteria), finals = readFinals(a.criteria, w.finals);
    const problem = finalsProblem(finals, true);
    if (problem) return problem;
    const overall = scoreOf(a.criteria, finals);
    if (!overall) return { refusal: "The overall score could not be worked out. Check every final rating." };
    const answer = words(w.queryResponse);
    if (part === "ANSWER" && answer.length < 5) return { refusal: "Add a comment for the employee.", fields: { queryResponse: "Add a comment for the employee." } };
    const changed = !sameFinals(before, finals);
    if (a.finalisedAt && changed) await keepRevision(tx, id, { reason: "CHANGED", note: stage.name, actorUserId, now });
    await writeFinals(tx, finals);
    // Only the supervisor writes the supervisor's part. Anyone else leaves a note on the stage.
    const texts = task.assigneeUserId && task.assigneeUserId === a.supervisorUserId && part === "FINALS" ? { supervisorComments: words(w.supervisorComments) || null, developmentPlan: words(w.developmentPlan) || null, nextPeriodGoals: words(w.nextPeriodGoals) || null } : {};
    await save({ ...texts, overallScore: new Prisma.Decimal(overall.score), overallBand: overall.band, finalisedAt: now, finalisedByUserId: actorUserId, returnedAt: null, returnedReason: null, ...(part === "ANSWER" ? { queryOutcome: changed ? "ADJUSTED" : "KEPT", queryResponse: answer, queryAnsweredAt: now } : {}) });
    return { facts: { overallRating: overall.score } };
  }
  if (part === "RESPOND") {
    if (w.response === "ACCEPT") {
      await save({ employeeAcceptedAt: now, queryReason: null, queryRaisedAt: null, queryOutcome: null, queryResponse: null, queryAnsweredAt: null });
      return { facts: { disagreed: false } };
    }
    if (w.response !== "DISAGREE") return { refusal: "Choose whether you accept the ratings." };
    const reason = words(w.queryReason), problem = checkQueryReason(reason);
    if (problem) return { refusal: problem, fields: { queryReason: problem } };
    await save({ employeeAcceptedAt: null, queryReason: reason, queryRaisedAt: now, queryOutcome: null, queryResponse: null, queryAnsweredAt: null });
    await tellHrOfDispute(tx, { id, organizationId: a.employee.organizationId, employeeName: `${a.employee.firstName} ${a.employee.lastName}`, employeeUserId: a.employee.user?.id ?? null }, "DISAGREED", task.id);
    return { facts: { disagreed: true } };
  }
  if (part === "SIGN_EMPLOYEE" || part === "SIGN_SUPERVISOR") {
    const signed = await signature(tx, w, part === "SIGN_EMPLOYEE" ? { employeeId: a.employeeId } : { userId: actorUserId });
    if (signed.problem) return { refusal: signed.problem, fields: { typedName: signed.problem } };
    // Signing says it was read. It changes nothing about whether they agreed.
    await save(part === "SIGN_EMPLOYEE" ? { employeeAcknowledgedAt: now, employeeSignedName: signed.name, employeeComments: words(w.employeeComments) || null } : { supervisorSignedAt: now, supervisorSignedName: signed.name });
    return {};
  }
  if (part === "PLAN") {
    const plan = words(w.developmentPlan), title = words(w.followUpTitle, 200), due = words(w.followUpOn, 10);
    if (plan.length < 5) return { refusal: "Write the development plan.", fields: { developmentPlan: "Write the development plan." } };
    if (Boolean(title) !== Boolean(due)) return { refusal: "A follow-up needs both what to look at and a date.", fields: { followUpOn: "A follow-up needs both what to look at and a date." } };
    if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)) || due < todayIsoDate())) return { refusal: "Choose a follow-up date that has not passed.", fields: { followUpOn: "Choose a date that has not passed." } };
    await save({ developmentPlan: plan, nextPeriodGoals: words(w.nextPeriodGoals) || null });
    if (due) await tx.appraisalFollowUp.create({ data: { appraisalId: id, title, dueOn: new Date(`${due}T00:00:00.000Z`), ownerUserId: a.supervisorUserId ?? actorUserId, createdByUserId: actorUserId } });
  }
  return {};
}

export const appraisalSubject: WorkflowSubject = {
  subjectType: APPRAISAL,
  manageCapability: HR,
  sendBackOnly: true,

  async load(tx, id) {
    const a = await tx.performanceAppraisal.findUnique({ where: { id }, include: { employee: person } });
    if (!a) return null;
    return {
      organizationId: a.employee.organizationId, requestType: appraisalRequestType(a.kind), subjectEmployeeId: a.employeeId, positionId: null, days: null, amount: null,
      facts: { appraisalKind: a.kind, disagreed: a.queryRaisedAt != null, overallRating: num(a.overallScore), ratingGap: null },
      label: a.title, detail: period(a),
      employeeName: `${a.employee.firstName} ${a.employee.lastName}`, employeeUserId: a.employee.user?.id ?? null,
      actionUrl: `/appraisals/${id}`, moduleKey: "hr", open: a.stage !== "APPROVED" && a.stage !== "CANCELLED",
      // Whoever evaluated stays the supervisor. Cover and acting officers do not carry over.
      namedOfficerUserId: a.supervisorUserId && (a.supervisorSource === "HR_OVERRIDE" || (a.supervisorSource === "REPORTING_LINE" && a.supervisorSubmittedAt)) ? a.supervisorUserId : null,
    };
  },

  complete: completeStage,

  async reopened(tx, id, { stages, graph, actorUserId, comment, now }): Promise<Facts | void> {
    await keepRevision(tx, id, { reason: "SENT_BACK", note: comment, actorUserId, now });
    const has = (action: Stage["action"], own?: boolean) => stages.some((s) => s.action === action && (own === undefined || (s.selector.kind === "SUBJECT") === own));
    const again: Prisma.PerformanceAppraisalUncheckedUpdateInput = {
      returnedAt: now, returnedReason: comment,
      // Rated again: nothing is compared until both are in once more.
      ...(has("SELF_ASSESS") || stages.some((s) => isMainEvaluation(graph, s.key)) ? { overallScore: null, overallBand: null } : {}),
      ...(has("SELF_ASSESS") ? { employeeSubmittedAt: null } : {}),
      ...(stages.some((s) => isMainEvaluation(graph, s.key)) ? { supervisorSubmittedAt: null, supervisorReviewedAt: null, finalisedAt: null } : {}),
      ...(has("MODERATE") ? { finalisedAt: null } : {}),
      ...(has("RESPOND") ? { employeeAcceptedAt: null, queryReason: null, queryRaisedAt: null, queryOutcome: null, queryResponse: null, queryAnsweredAt: null } : {}),
      ...(has("ACKNOWLEDGE", true) ? { employeeAcknowledgedAt: null, employeeSignedName: null } : {}),
      ...(has("ACKNOWLEDGE", false) ? { supervisorSignedAt: null, supervisorSignedName: null } : {}),
    };
    await tx.performanceAppraisal.update({ where: { id }, data: again });
    await tx.appraisalReview.updateMany({ where: { appraisalId: id, stageKey: { in: stages.map((s) => s.key) } }, data: { submittedAt: null } });
    // Agreed again when the plan is: nobody has started on these.
    if (has("PLAN")) await tx.appraisalFollowUp.deleteMany({ where: { appraisalId: id, doneAt: null } });
    if (has("RESPOND")) return { disagreed: false };
  },

  async beforeFinal(tx, id) {
    const a = await loadForWork(tx, id);
    if (!a) return GONE.refusal;
    return a.supervisorSubmittedAt ? null : "Nobody has evaluated the employee, so it cannot be finished.";
  },

  async apply(tx, id, { outcome, now }) {
    if (outcome === "REJECTED" || outcome === "RETURNED") throw new Error("An appraisal is only sent back to an earlier stage.");
    const a = await loadForWork(tx, id);
    if (!a) throw new Error("This appraisal no longer exists.");
    if (outcome !== "CANCELLED") {
      if (a.overallScore == null) await startFinals(tx, id);
      await tx.performanceAppraisal.update({ where: { id }, data: { stage: "APPROVED", status: "COMPLETED", completedAt: now, lockedAt: now, finalisedAt: a.finalisedAt ?? now, appealUntil: a.template?.appealDays ? new Date(now.getTime() + a.template.appealDays * DAY) : null } });
    }
    // Ratings are never put in a message.
    return { title: `Appraisal finished: ${a.title}`, message: "Your appraisal is finished and locked. You can read it at any time.", severity: "INFORMATION" };
  },

  async project(tx, id, tasks, graph) {
    const a = await tx.performanceAppraisal.findUnique({ where: { id }, select: { stage: true, supervisorUserId: true, supervisorSource: true, queryRaisedAt: true, queryAnsweredAt: true } });
    if (!a) return;
    const open = tasks.filter((t) => t.status === "PENDING" || t.status === "HELD");
    const main = tasks.filter((t) => isMainEvaluation(graph, t.stageKey) && t.status !== "CANCELLED").at(-1);
    const data: Prisma.PerformanceAppraisalUncheckedUpdateInput = {};
    // HR may have named someone after the evaluation, who then finishes it.
    const keep = main?.status === "HELD" && a.supervisorSource === "HR_OVERRIDE";
    if (main && !keep && (main.assigneeUserId || main.status !== "COMPLETED") && (main.status !== "COMPLETED" || a.supervisorSource !== "HR_OVERRIDE") && main.assigneeUserId !== a.supervisorUserId) {
      data.supervisorUserId = main.assigneeUserId;
      data.supervisorSource = !main.assigneeUserId ? null : main.capacity === "MANUAL" ? "HR_OVERRIDE" : main.capacity === "PRIMARY" ? "REPORTING_LINE" : "COVER";
    }
    const stage = shortStage(open.map((t) => t.action), unanswered(a));
    if (stage && stage !== a.stage && a.stage !== "APPROVED" && a.stage !== "CANCELLED") data.stage = stage;
    if (Object.keys(data).length) await tx.performanceAppraisal.update({ where: { id }, data });
  },
};

// ---------------------------------------------------------------- appeals

/** Everyone who had a part in the appraisal itself. None of them may decide the appeal. */
async function tookPart(tx: Tx, appraisalId: string): Promise<string[]> {
  const [a, decisions] = await Promise.all([
    tx.performanceAppraisal.findUnique({ where: { id: appraisalId }, select: { supervisorUserId: true, finalisedByUserId: true, hrReviewedByUserId: true, gmApprovedByUserId: true } }),
    tx.workflowDecision.findMany({ where: { instance: { subjectType: APPRAISAL, subjectId: appraisalId } }, select: { actorUserId: true } }),
  ]);
  return [...new Set([...Object.values(a ?? {}), ...decisions.map((d) => d.actorUserId)].filter((v): v is string => typeof v === "string"))];
}

export const appealSubject: WorkflowSubject = {
  subjectType: APPEAL,
  manageCapability: HR,

  async load(tx, id) {
    const row = await tx.appraisalAppeal.findUnique({ where: { id }, include: { appraisal: { include: { employee: person } } } });
    if (!row) return null;
    const { appraisal: a } = row;
    return {
      organizationId: row.organizationId, requestType: APPEAL_REQUEST_TYPE, subjectEmployeeId: row.employeeId, positionId: null, days: null, amount: null,
      facts: { appraisalKind: a.kind, disagreed: true, overallRating: num(a.overallScore), ratingGap: null },
      label: `appeal of ${a.title}`, detail: period(a),
      employeeName: `${a.employee.firstName} ${a.employee.lastName}`, employeeUserId: a.employee.user?.id ?? null,
      actionUrl: `/appraisals/${a.id}`, moduleKey: "hr", open: row.status === "PENDING",
      excludedUserIds: await tookPart(tx as Tx, a.id),
    };
  },

  /** An officer may set what the ratings should become. Whoever approves settles them. */
  async complete(tx, id, { stage, work, actorUserId }) {
    const row = await tx.appraisalAppeal.findUnique({ where: { id }, include: { appraisal: { include: { criteria: true } } } });
    if (!row) return GONE;
    const sent = obj(work).finals;
    if (sent != null) {
      const finals = readFinals(row.appraisal.criteria, sent), problem = finalsProblem(finals, true);
      if (problem) return problem;
      if (sameFinals(finalsOf(row.appraisal.criteria), finals)) {
        if (stage.action === "APPROVE") return { refusal: "Change at least one rating to uphold the appeal. To keep the ratings, reject it." };
        return {};
      }
      await tx.appraisalAppeal.update({ where: { id }, data: { proposedRatings: json(Object.fromEntries(finals.map((f) => [f.questionId, f.rating]))), proposedByUserId: actorUserId } });
    } else if (stage.action === "APPROVE" && !row.proposedRatings) return { refusal: "Set the new ratings first. To keep the ratings, reject the appeal." };
    return {};
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const row = await tx.appraisalAppeal.findUniqueOrThrow({ where: { id }, include: { appraisal: { include: { criteria: true } } } });
    const status = outcome === "APPROVED" ? "UPHELD" : outcome === "REJECTED" ? "NOT_UPHELD" : outcome === "RETURNED" ? "RETURNED" : outcome === "CANCELLED" ? "WITHDRAWN" : "NOTED";
    const closed = await tx.appraisalAppeal.updateMany({ where: { id, status: "PENDING" }, data: { status, outcomeComment: comment, decidedAt: now, decidedByUserId: actorUserId } });
    if (closed.count !== 1) throw new Error("This appeal is no longer open.");
    if (status === "UPHELD") {
      const finals = readFinals(row.appraisal.criteria, row.proposedRatings), overall = scoreOf(row.appraisal.criteria, finals);
      if (finalsProblem(finals, true) || !overall) throw new Error("The new ratings are not complete.");
      // The appraisal as it was finished stays on record.
      await keepRevision(tx, row.appraisalId, { reason: "APPEAL", note: comment, actorUserId, now });
      await writeFinals(tx, finals);
      await tx.performanceAppraisal.update({ where: { id: row.appraisalId }, data: { overallScore: new Prisma.Decimal(overall.score), overallBand: overall.band } });
    }
    const said = { UPHELD: "It was upheld, and the ratings were changed. The earlier ones stay on record.", NOT_UPHELD: "It was not upheld. The ratings stand.", RETURNED: "It was returned to you. Read the reason, then appeal again if you still want to.", WITHDRAWN: "It was withdrawn.", NOTED: "It was recorded. The ratings stand." }[status];
    return { title: `Appeal: ${row.appraisal.title}`, message: `${said}${comment ? ` ${comment}` : ""}`, severity: "INFORMATION" };
  },
};
