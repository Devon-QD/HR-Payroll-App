/**
 * Workflow Execution Engine. Every move of a request happens in one
 * transaction under one lock: the decision, the next stage, the business
 * effect and the messages are saved together or not at all.
 */
import { Prisma, type WorkflowTask } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { atStage, checkActor, checkOfficer, seatsOf, toTell, type Capacity, type Officer } from "@/src/modules/governance/lib/authority";
import { baseFacts } from "@/src/modules/governance/lib/facts";
import { stagesAfter, testsOf, type Outcome } from "@/src/modules/governance/lib/graph";
import { ACTION_LABEL, REJECTING_ACTIONS, type Facts, type GraphState, type HumanAction, type OrgSnapshot, type RequestContext, type Stage, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { approversOf, excludedFor, planStage, reopenOn, runOn, type Party, type RunResult, type StagePlan } from "@/src/modules/governance/lib/plan";
import { recordOf } from "@/src/modules/governance/lib/rounds";
import { signatureStatement, type DecisionWord } from "@/src/modules/governance/lib/statement";
import { deliverSoon, enqueue, type OutboxMessage } from "@/src/modules/governance/services/outbox";
import { workflowSubject, type EmployeeMessage, type SubjectInfo, type Tx, type WorkflowOutcome, type WorkflowSubject } from "@/src/modules/governance/services/subjects";

/** A refusal the person can read. Nothing was saved. */
export class WorkflowRefusal extends Error {}

const OPEN_TASKS = ["PENDING", "HELD"] as const;
const TX = { maxWait: 10_000, timeout: 30_000 };
type Json = Prisma.InputJsonValue;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Json;

type StoredContext = { state: GraphState; request: { requestType: string; subjectEmployeeId: string; positionId: string | null; initiatorUserId: string | null; days: number | null; amount: number | null; facts: Facts; excludedUserIds?: string[] } };
type Explanation = { trace: unknown; required?: number; onBehalfOf?: Officer["onBehalfOf"]; note?: string };

type Run = {
  tx: Tx;
  now: Date;
  org: OrgSnapshot;
  graph: WorkflowGraph;
  request: RequestContext;
  subject: WorkflowSubject;
  info: SubjectInfo;
  instance: { id: string; organizationId: string; subjectId: string; subjectType: string; revision: number; workflowName: string; workflowVersion: number | null; /** Null while it is open. */ outcome: string | null };
  state: GraphState;
  tasks: WorkflowTask[];
  messages: OutboxMessage[];
  actorUserId: string | null;
};

function capabilityCodes(graph: WorkflowGraph, subject: WorkflowSubject): string[] {
  return [subject.manageCapability, ...graph.stages.flatMap((s) => (s.selector.kind === "CAPABILITY" ? [s.selector.capabilityCode] : []))];
}

/** False for tasks from before the stage was opened again. Their decisions stay on record but do not count now. */
const counts = (run: Pick<Run, "state">, t: WorkflowTask) => t.round > (run.state.since?.[t.stageKey ?? ""] ?? 0);

function parties(run: Pick<Run, "state" | "tasks">): Party[] {
  return run.tasks.flatMap((t): Party[] => {
    const userId = t.decidedByUserId ?? t.assigneeUserId;
    if (!userId || !t.stageKey) return [];
    if (t.status === "COMPLETED") return [{ userId, stageKey: t.stageKey, decided: counts(run, t) }];
    return t.status === "PENDING" ? [{ userId, stageKey: t.stageKey, decided: false }] : [];
  });
}

async function event(run: Run, eventType: string, input: { taskId?: string; comment?: string | null; data?: unknown; actor?: string | null } = {}) {
  await run.tx.workflowEvent.create({
    data: { instanceId: run.instance.id, taskId: input.taskId ?? null, eventType, actorUserId: input.actor === undefined ? run.actorUserId : input.actor, comment: input.comment ?? null, ...(input.data === undefined ? {} : { data: json(input.data) }) },
  });
}

async function addTask(run: Run, stage: Stage, data: Partial<Prisma.WorkflowTaskUncheckedCreateInput>): Promise<WorkflowTask> {
  const round = Math.max(0, ...run.tasks.filter((t) => t.stageKey === stage.key).map((t) => t.round));
  const task = await run.tx.workflowTask.create({
    data: {
      instanceId: run.instance.id,
      sequence: Math.max(0, ...run.tasks.map((t) => t.sequence)) + 1,
      action: stage.action,
      assigneeRule: "STAGE_SELECTOR",
      routeSource: "STAGE_SELECTOR",
      label: stage.name,
      stageKey: stage.key,
      round: round + 1,
      activatedAt: run.now,
      ...data,
    },
  });
  run.tasks.push(task);
  return task;
}

async function setTask(run: Run, task: WorkflowTask, data: Prisma.WorkflowTaskUncheckedUpdateInput) {
  const updated = await run.tx.workflowTask.update({ where: { id: task.id }, data });
  run.tasks[run.tasks.findIndex((t) => t.id === task.id)] = updated;
}

function tellOfficer(run: Run, task: WorkflowTask, stage: Stage, officer: Officer) {
  const own = officer.capacity === "EMPLOYEE";
  const instead = officer.onBehalfOf ? ` You are acting for ${officer.onBehalfOf.name}${officer.authorityReference ? ` (${officer.authorityReference})` : ""}.` : "";
  run.messages.push({
    eventKey: `task:${task.id}:assigned`,
    topic: "TASK_ASSIGNED",
    title: `${ACTION_LABEL[stage.action]}: ${run.info.label}`,
    message: own ? `Your ${run.info.label}, ${run.info.detail}, needs your part: "${stage.name}".` : `${run.info.employeeName}, ${run.info.label}, ${run.info.detail}. This is waiting for you at "${stage.name}".${instead}`,
    moduleKey: run.info.moduleKey,
    actionUrl: run.info.actionUrl,
    relatedType: run.instance.subjectType,
    relatedId: recordOf(run.instance.subjectId),
    userIds: officer.userId ? [officer.userId] : [],
    capabilityCode: officer.userId ? null : officer.capabilityCode,
    excludeUserIds: run.info.employeeUserId && !own ? [run.info.employeeUserId] : [],
  });
}

/** A stage opened again tells people again. */
const pass = (run: Run, stage: Stage) => { const since = run.state.since?.[stage.key]; return since ? `:after${since}` : ""; };

/** The others a stage is set to tell. Its notes are not included. */
function tellOthers(run: Run, stage: Stage, what: string) {
  if (!stage.alsoTell?.length) return;
  const { userIds, capabilityCodes } = toTell(run.org, stage.alsoTell, run.request, approversOf(run.org, run.graph, run.request));
  const label = run.info.othersLabel ?? run.info.label;
  const base = {
    topic: "EMPLOYEE_PROGRESS" as const, title: `For your information: ${label}`, message: `${run.info.employeeName}, ${label}, ${run.info.detail}. ${what} You don't need to do anything.`,
    // Being told does not open the request itself.
    moduleKey: run.info.moduleKey, actionUrl: "/notifications", relatedType: run.instance.subjectType, relatedId: recordOf(run.instance.subjectId), excludeUserIds: [run.info.employeeUserId, run.actorUserId].filter((id): id is string => id != null),
  };
  const key = `instance:${run.instance.id}:stage:${stage.key}${pass(run, stage)}:others`;
  if (userIds.length) run.messages.push({ ...base, eventKey: key, userIds });
  for (const code of capabilityCodes) run.messages.push({ ...base, eventKey: `${key}:${code}`, userIds: [], capabilityCode: code });
}

function tellEmployee(run: Run, key: string, topic: "EMPLOYEE_OUTCOME" | "EMPLOYEE_PROGRESS", message: EmployeeMessage) {
  run.messages.push({
    eventKey: `instance:${run.instance.id}:${key}`,
    topic,
    ...message,
    moduleKey: run.info.moduleKey,
    actionUrl: run.info.actionUrl,
    relatedType: run.instance.subjectType,
    relatedId: recordOf(run.instance.subjectId),
    userIds: run.info.employeeUserId ? [run.info.employeeUserId] : [],
    instanceId: run.instance.id,
  });
}

/** Make the saved tasks of a stage match its plan, keeping those that still fit. */
async function assign(run: Run, plan: Extract<StagePlan, { kind: "ASSIGN" }>, why: string | null) {
  const mine = run.tasks.filter((t) => t.stageKey === plan.stage.key && counts(run, t));
  const decided = new Set(mine.filter((t) => t.status === "COMPLETED").map((t) => t.decidedByUserId));
  const open = mine.filter((t) => (OPEN_TASKS as readonly string[]).includes(t.status));
  const same = (t: WorkflowTask, o: Officer) => t.status === "PENDING" && t.assigneeUserId === o.userId && (t.capabilityCode ?? null) === o.capabilityCode && t.capacity === o.capacity && (t.delegationId ?? null) === o.coverageId && (o.capacity !== "ACTING" || t.authorityReference === o.authorityReference);
  const wanted = plan.officers.filter((o) => !o.userId || !decided.has(o.userId));
  const round = Math.max(0, ...run.tasks.filter((t) => t.stageKey === plan.stage.key).map((t) => t.round)) + 1;
  for (const task of open) {
    if (wanted.some((o) => same(task, o))) continue;
    await setTask(run, task, { status: "CANCELLED", decidedAt: run.now, decisionComment: why ?? "Moved to another officer." });
    if (task.status === "PENDING") await event(run, "REASSIGNED", { taskId: task.id, comment: why, data: { from: task.assigneeUserId, to: wanted.map((o) => o.userId) } });
    // The one who had it is told, so they stop looking for it.
    if (task.status === "PENDING" && task.assigneeUserId && task.assigneeUserId !== run.actorUserId && !wanted.some((o) => o.userId === task.assigneeUserId)) run.messages.push({
      eventKey: `task:${task.id}:moved`, topic: "TASK_MOVED", title: `No longer with you: ${run.info.label}`, message: `${run.info.employeeName}, ${run.info.label}, ${run.info.detail}, has gone to someone else at "${plan.stage.name}". You don't need to do anything.`,
      moduleKey: run.info.moduleKey, actionUrl: "/notifications", relatedType: run.instance.subjectType, relatedId: recordOf(run.instance.subjectId), userIds: [task.assigneeUserId],
    });
  }
  for (const officer of wanted) {
    if (open.some((t) => same(t, officer))) continue;
    const task = await addTask(run, plan.stage, {
      status: "PENDING",
      round,
      assigneeUserId: officer.userId,
      assigneeEmployeeId: officer.employeeId,
      assigneePositionId: officer.positionId,
      capabilityCode: officer.capabilityCode,
      originalAssigneeUserId: officer.onBehalfOf?.userId ?? null,
      delegationId: officer.coverageId,
      capacity: officer.capacity,
      authorityReference: officer.authorityReference,
      dueAt: plan.stage.escalateAfterHours ? new Date(run.now.getTime() + plan.stage.escalateAfterHours * 3_600_000) : null,
      explanation: json({ trace: plan.trace, required: plan.required, onBehalfOf: officer.onBehalfOf, note: plan.duplicateOf ? "This officer also has another stage of this request." : undefined } satisfies Explanation),
    });
    await event(run, "ASSIGNED", { taskId: task.id, comment: why, data: { officer: officer.name, capacity: officer.capacity, onBehalfOf: officer.onBehalfOf?.name ?? null, authorityReference: officer.authorityReference } });
    tellOfficer(run, task, plan.stage, officer);
  }
}

async function hold(run: Run, plan: Extract<StagePlan, { kind: "HOLD" }>) {
  const open = run.tasks.filter((t) => t.stageKey === plan.stage.key && (OPEN_TASKS as readonly string[]).includes(t.status));
  for (const task of open.filter((t) => t.status === "PENDING")) await setTask(run, task, { status: "CANCELLED", decidedAt: run.now, decisionComment: plan.reason });
  if (open.some((t) => t.status === "HELD")) return;
  const task = await addTask(run, plan.stage, { status: "HELD", explanation: json({ trace: plan.trace, note: plan.reason } satisfies Explanation) });
  await event(run, "HELD", { taskId: task.id, comment: plan.reason });
  run.messages.push({
    eventKey: `task:${task.id}:held`,
    topic: "HELD",
    title: `On hold: ${run.info.label}`,
    message: `${run.info.employeeName}, ${run.info.label}, ${run.info.detail}. Nobody can act at "${plan.stage.name}". ${plan.reason} Assign an officer, or correct the route.`,
    severity: "WARNING",
    moduleKey: run.info.moduleKey,
    actionUrl: run.info.actionUrl,
    relatedType: run.instance.subjectType,
    relatedId: recordOf(run.instance.subjectId),
    userIds: [],
    capabilityCode: run.subject.manageCapability,
    excludeUserIds: run.info.employeeUserId ? [run.info.employeeUserId] : [],
  });
}

async function savePlan(run: Run, plan: StagePlan, why: string | null = null) {
  const { stage } = plan;
  if (plan.kind === "ASSIGN") return assign(run, plan, why);
  if (plan.kind === "HOLD") return hold(run, plan);
  for (const t of run.tasks.filter((t) => t.stageKey === stage.key && (OPEN_TASKS as readonly string[]).includes(t.status))) await setTask(run, t, { status: "CANCELLED", decidedAt: run.now });
  if (plan.kind === "NOTIFY") {
    const task = await addTask(run, stage, { status: "COMPLETED", decidedAt: run.now });
    await event(run, "NOTIFIED", { taskId: task.id });
    tellOthers(run, stage, `It has reached "${stage.name}".`);
    tellEmployee(run, `stage:${stage.key}${pass(run, stage)}`, "EMPLOYEE_PROGRESS", { title: stage.name, message: `Your ${run.info.label}, ${run.info.detail}, has reached "${stage.name}".`, severity: "INFORMATION" });
    return;
  }
  if (plan.kind === "PASS_OVER") {
    const task = await addTask(run, stage, { status: "SKIPPED", decidedAt: run.now, explanation: json({ trace: plan.trace, note: plan.reason } satisfies Explanation) });
    await event(run, "SKIPPED", { taskId: task.id, comment: plan.reason });
    return;
  }
  const task = await addTask(run, stage, {
    status: "COMPLETED",
    decidedAt: run.now,
    assigneeUserId: plan.officer.userId,
    decidedByUserId: plan.officer.userId,
    capacity: plan.officer.capacity,
    explanation: json({ trace: plan.trace, note: `${plan.officer.name} already signed this at an earlier stage.` } satisfies Explanation),
  });
  await event(run, "CONSOLIDATED", { taskId: task.id, actor: null, data: { earlierStageKey: plan.earlierStageKey, officer: plan.officer.name } });
}

const INSTANCE_STATUS = { APPROVED: "COMPLETED", ACKNOWLEDGED: "COMPLETED", NOTIFIED: "COMPLETED", REJECTED: "REJECTED", RETURNED: "RETURNED", CANCELLED: "CANCELLED" } as const;

/** HR hears of every approval without being given a part in it. Whoever decided already knows. */
function tellManagers(run: Run, outcome: "APPROVED" | "ACKNOWLEDGED") {
  const word = outcome === "APPROVED" ? "approved" : "recorded";
  const by = run.actorUserId ? run.org.users.get(run.actorUserId)?.name : null;
  run.messages.push({
    eventKey: `instance:${run.instance.id}:outcome:managers`,
    topic: "MANAGER_OUTCOME",
    title: `${outcome === "APPROVED" ? "Approved" : "Recorded"}: ${run.info.label}`,
    message: `${run.info.employeeName}, ${run.info.label}, ${run.info.detail}, was ${word}${by ? ` by ${by}` : ""}. You don't need to do anything.`,
    moduleKey: run.info.moduleKey, actionUrl: run.info.actionUrl, relatedType: run.instance.subjectType, relatedId: recordOf(run.instance.subjectId),
    userIds: [], capabilityCode: run.subject.manageCapability,
    excludeUserIds: [run.info.employeeUserId, run.actorUserId].filter((id): id is string => id != null),
  });
}

/** Close the workflow: stop open tasks, apply the effect, tell the employee. */
async function finish(run: Run, outcome: WorkflowOutcome, comment: string | null) {
  for (const t of run.tasks.filter((t) => (OPEN_TASKS as readonly string[]).includes(t.status))) await setTask(run, t, { status: "CANCELLED", decidedAt: run.now });
  if (outcome === "APPROVED" || outcome === "ACKNOWLEDGED") {
    const refusal = await run.subject.beforeFinal?.(run.tx, run.instance.subjectId, run.info);
    if (refusal) throw new WorkflowRefusal(refusal);
  }
  const message = await run.subject.apply(run.tx, run.instance.subjectId, { outcome, actorUserId: run.actorUserId, comment, now: run.now });
  // Always sent. It is part of the engine, not a stage someone can remove.
  tellEmployee(run, "outcome", "EMPLOYEE_OUTCOME", message);
  if (run.subject.tellsManagers && (outcome === "APPROVED" || outcome === "ACKNOWLEDGED")) tellManagers(run, outcome);
  await event(run, outcome === "CANCELLED" ? "CANCELLED" : "COMPLETED", { comment, data: { outcome } });
  await save(run, outcome);
}

async function save(run: Run, outcome: WorkflowOutcome | null) {
  const held = run.tasks.some((t) => t.status === "HELD");
  const { asOf: _asOf, ...request } = run.request;
  const moved = await run.tx.workflowInstance.updateMany({
    where: { id: run.instance.id, revision: run.instance.revision },
    data: {
      revision: { increment: 1 },
      contextSnapshot: json({ state: run.state, request }),
      status: outcome ? INSTANCE_STATUS[outcome] : held ? "HELD" : "ACTIVE",
      ...(outcome ? { outcome, completedAt: run.now } : {}),
    },
  });
  if (moved.count !== 1) throw new WorkflowRefusal("This request just changed. Refresh and try again.");
  await run.subject.project?.(run.tx, run.instance.subjectId, run.tasks, run.graph);
  await enqueue(run.tx, run.instance.organizationId, run.messages);
}

async function carryOn(run: Run, result: RunResult, comment: string | null = null) {
  run.state = result.state;
  for (const plan of result.plans) await savePlan(run, plan);
  if (result.outcome) await finish(run, result.outcome as Outcome, comment);
  else await save(run, null);
}

// ---------------------------------------------------------------- start

export async function startWorkflow(
  tx: Tx,
  input: { subjectType: string; subjectId: string; definitionId: string; org?: OrgSnapshot; startedByUserId: string | null; /** Null when starting it gives no part in it, as with an appraisal round. Absent = whoever started it. */ initiatorUserId?: string | null; resubmissionOfSubjectId?: string | null; now?: Date },
): Promise<{ instanceId: string; outcome: string | null }> {
  const now = input.now ?? new Date();
  const subject = workflowSubject(input.subjectType);
  await lockAdvisoryXact(tx, "workflow", input.subjectType, input.subjectId);
  const existing = await tx.workflowInstance.findFirst({
    where: { subjectType: input.subjectType, subjectId: input.subjectId, OR: [{ mode: "AUTHORITATIVE" }, { engineVersion: 2 }] },
    select: { id: true, engineVersion: true, outcome: true },
  });
  if (existing?.engineVersion === 2) return { instanceId: existing.id, outcome: existing.outcome };
  if (existing) throw new WorkflowRefusal("This request is already being handled by the earlier approval process.");

  const info = await subject.load(tx, input.subjectId);
  if (!info) throw new WorkflowRefusal("The request no longer exists.");
  const definition = await tx.workflowDefinition.findFirst({ where: { id: input.definitionId, organizationId: info.organizationId } });
  if (!definition?.graph) throw new WorkflowRefusal("No published workflow applies to this request.");
  const graph = definition.graph as unknown as WorkflowGraph;
  const org = input.org ?? (await loadOrgSnapshot(info.organizationId, { asOf: now, capabilityCodes: capabilityCodes(graph, subject), db: tx }));
  const known = {
    requestType: info.requestType,
    subjectEmployeeId: info.subjectEmployeeId,
    positionId: info.positionId,
    initiatorUserId: input.initiatorUserId === undefined ? input.startedByUserId : input.initiatorUserId,
    namedOfficerUserId: info.namedOfficerUserId ?? null,
    ...(info.excludedUserIds?.length ? { excludedUserIds: info.excludedUserIds } : {}),
    days: info.days,
    amount: info.amount,
    asOf: now,
  };
  const request: RequestContext = { ...known, facts: { ...baseFacts(org, known), ...info.facts, ...(await subject.measure?.(tx, input.subjectId, testsOf(graph))) } };
  const result = runOn(org, graph, null, null, request, []);
  const instance = await tx.workflowInstance.create({
    data: {
      organizationId: info.organizationId,
      definitionId: definition.id,
      workflowKey: definition.workflowKey,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      subjectEmployeeId: info.subjectEmployeeId,
      mode: "AUTHORITATIVE",
      engineVersion: 2,
      routeSnapshot: json({ version: 2, plans: result.plans }),
      resubmissionOfSubjectId: input.resubmissionOfSubjectId ?? null,
      startedByUserId: input.startedByUserId,
    },
  });
  const run: Run = {
    tx, now, org, graph, request, subject, info, state: result.state, tasks: [], messages: [], actorUserId: input.startedByUserId,
    instance: { id: instance.id, organizationId: info.organizationId, subjectId: input.subjectId, subjectType: input.subjectType, revision: 0, workflowName: definition.name, workflowVersion: definition.templateVersion, outcome: null },
  };
  await event(run, input.resubmissionOfSubjectId ? "RESUBMITTED" : "STARTED", { data: { workflow: definition.name, version: definition.templateVersion, requestType: info.requestType, resubmissionOfSubjectId: input.resubmissionOfSubjectId ?? null } });
  await carryOn(run, result);
  return { instanceId: instance.id, outcome: result.outcome };
}

// ---------------------------------------------------------------- load and lock

async function open(tx: Tx, instanceId: string, actorUserId: string | null, now: Date): Promise<Run | null> {
  const key = await tx.workflowInstance.findUnique({ where: { id: instanceId }, select: { subjectType: true, subjectId: true } });
  if (!key) return null;
  await lockAdvisoryXact(tx, "workflow", key.subjectType, key.subjectId);
  const instance = await tx.workflowInstance.findUniqueOrThrow({ where: { id: instanceId }, include: { definition: true, tasks: { orderBy: { sequence: "asc" } } } });
  if (instance.engineVersion !== 2 || !instance.definition.graph) return null;
  const subject = workflowSubject(instance.subjectType);
  const info = await subject.load(tx, instance.subjectId);
  if (!info) return null;
  const graph = instance.definition.graph as unknown as WorkflowGraph;
  const stored = instance.contextSnapshot as unknown as StoredContext;
  return {
    tx, now, graph, subject, info, actorUserId,
    // Read inside the lock, so a change of authority a moment ago counts.
    org: await loadOrgSnapshot(instance.organizationId, { asOf: now, capabilityCodes: capabilityCodes(graph, subject), db: tx }),
    request: { ...stored.request, asOf: now, namedOfficerUserId: info.namedOfficerUserId ?? null },
    state: stored.state,
    tasks: instance.tasks,
    messages: [],
    instance: { id: instance.id, organizationId: instance.organizationId, subjectId: instance.subjectId, subjectType: instance.subjectType, revision: instance.revision, workflowName: instance.definition.name, workflowVersion: instance.definition.templateVersion, outcome: instance.outcome },
  };
}

const isOpen = (run: Run) => run.info.open && !run.state.ended && run.tasks.some((t) => (OPEN_TASKS as readonly string[]).includes(t.status));

// ---------------------------------------------------------------- decide

export type DecideInput = { taskId: string; organizationId: string; actorUserId: string; decision: "COMPLETE" | "REJECT" | "RETURN" | "SEND_BACK"; /** COMPLETE: what the stage's own form sent, for subjects that keep some. */ work?: unknown; /** SEND_BACK: the stage it goes to. */ toStageKey?: string | null; comment?: string | null; audit?: { ipAddress?: string | null; userAgent?: string | null; clientHostName?: string | null }; now?: Date };
export type DecideResult = { ok: true; message: string; outcome: string | null; statement: string } | { ok: false; message: string; fields?: Record<string, string> };

export async function decideTask(input: DecideInput): Promise<DecideResult> {
  const now = input.now ?? new Date();
  const comment = input.comment?.trim() || null;
  if (input.decision !== "COMPLETE" && !comment) return { ok: false, message: "Give a reason." };
  try {
    const result = await prisma.$transaction(async (tx): Promise<DecideResult> => {
      const found = await tx.workflowTask.findFirst({ where: { id: input.taskId, instance: { organizationId: input.organizationId, engineVersion: 2 } }, select: { instanceId: true } });
      const run = found && (await open(tx, found.instanceId, input.actorUserId, now));
      if (!run) return { ok: false, message: "We couldn't find this request. It may have been deleted — refresh the page." };
      const task = run.tasks.find((t) => t.id === input.taskId)!;
      const stage = run.graph.stages.find((s) => s.key === task.stageKey);
      if (!stage) return { ok: false, message: "That stage no longer exists." };
      if (task.status !== "PENDING" || !isOpen(run)) {
        // Pressed twice: the first one counted.
        const before = await tx.workflowDecision.findUnique({ where: { taskId: task.id } });
        const word = input.decision === "COMPLETE" ? stage.action : input.decision;
        if (before?.actorUserId === input.actorUserId && before.decision === word) return { ok: true, message: "Already recorded.", outcome: null, statement: before.statement };
        return { ok: false, message: before ? `${before.actorName} has already dealt with this.` : "This is no longer waiting for a decision." };
      }
      if (run.subject.sendBackOnly && (input.decision === "REJECT" || input.decision === "RETURN")) return { ok: false, message: "This cannot be rejected or returned. Send it back to an earlier stage instead." };
      if (input.decision === "REJECT" && !REJECTING_ACTIONS.has(stage.action)) return { ok: false, message: `"${stage.name}" cannot reject a request. Return it for correction instead.` };
      if (input.decision !== "COMPLETE" && stage.selector.kind === "SUBJECT") return { ok: false, message: "This is your own request, so you can only complete your part. To stop the request, withdraw it." };
      const back = input.decision === "SEND_BACK" ? run.graph.stages.find((s) => s.key === input.toStageKey) : undefined;
      if (input.decision === "SEND_BACK" && !(back && stage.sendBackTo?.includes(back.key) && run.state.stages[back.key] === "DONE" && stagesAfter(run.graph, back.key).has(stage.key))) return { ok: false, message: "It cannot be sent back to that stage." };
      if (input.decision === "COMPLETE" && stage.needsNote && !comment) return { ok: false, message: `Write a note first. "${stage.name}" asks for one.` };
      if (input.decision === "COMPLETE" && stage.needsDocument && run.info.facts.hasDocument === false) return { ok: false, message: `A supporting document has to be on the request before "${stage.name}" can be completed.` };

      const excluded = excludedFor(run.graph, stage, parties(run));
      if (stage.independent && run.request.initiatorUserId) excluded.add(run.request.initiatorUserId);
      const pool = task.capabilityCode != null && (run.org.capabilityHolders.get(task.capabilityCode) ?? []).includes(input.actorUserId);
      const allowed = checkActor(
        run.org, input.actorUserId, pool ? [task.capabilityCode!] : [],
        { assigneeUserId: task.assigneeUserId, capabilityCode: task.capabilityCode, delegationId: task.delegationId, capacity: (task.capacity ?? "PRIMARY") as Capacity, onBehalfOfUserId: task.originalAssigneeUserId, authorityReference: task.authorityReference },
        { action: stage.action as HumanAction, request: atStage(run.request, stage) },
        excluded,
      );
      if (!allowed.ok) return { ok: false, message: allowed.message };
      if (input.decision === "COMPLETE" && run.subject.complete) {
        const done = await run.subject.complete(tx, run.instance.subjectId, { stage, graph: run.graph, task, actorUserId: input.actorUserId, work: input.work, comment, now });
        if ("refusal" in done) return { ok: false, message: done.refusal, fields: done.fields };
        // What was just saved can change who comes next and which way it goes.
        run.info = (await run.subject.load(tx, run.instance.subjectId)) ?? run.info;
        run.request = { ...run.request, namedOfficerUserId: run.info.namedOfficerUserId ?? null, facts: { ...run.request.facts, ...done.facts } };
      }

      const actor = run.org.users.get(input.actorUserId)!;
      const seat = run.org.positions.get(task.assigneeUserId === actor.id && task.assigneePositionId ? task.assigneePositionId : (seatsOf(run.org, actor.id)[0] ?? ""));
      const explained = (task.explanation ?? {}) as Explanation;
      const principal = allowed.onBehalfOfUserId ? run.org.users.get(allowed.onBehalfOfUserId) : undefined;
      const principalSeat = principal ? run.org.positions.get(seatsOf(run.org, principal.id)[0] ?? "") : undefined;
      const onBehalfOf: Officer["onBehalfOf"] = principal
        ? { userId: principal.id, positionId: principalSeat?.id ?? null, name: principal.name, positionTitle: principalSeat?.title ?? null }
        : (explained.onBehalfOf ?? null);
      const cover = allowed.coverageId ? run.org.coverages.find((c) => c.id === allowed.coverageId) : undefined;
      const word: DecisionWord = input.decision === "COMPLETE" ? stage.action : input.decision;
      const statement = signatureStatement(word, { name: actor.name, positionTitle: seat?.title ?? null }, { capacity: allowed.capacity, onBehalfOf, authorityReference: allowed.authorityReference });

      await setTask(run, task, { status: input.decision === "COMPLETE" ? "COMPLETED" : input.decision === "REJECT" ? "REJECTED" : "RETURNED", decidedAt: now, decidedByUserId: actor.id, decisionComment: comment });
      await tx.workflowDecision.create({
        data: {
          instanceId: run.instance.id, taskId: task.id, stageKey: stage.key, stageName: stage.name, stageAction: stage.action, decision: word, comment,
          actorUserId: actor.id, actorName: actor.name, actorPositionId: seat?.id ?? null, actorPositionTitle: seat?.title ?? null,
          capacity: allowed.capacity, onBehalfOfUserId: onBehalfOf?.userId ?? null, onBehalfOfName: onBehalfOf?.name ?? null, onBehalfOfPosition: onBehalfOf?.positionTitle ?? null,
          authorityReference: allowed.authorityReference, authorityScope: cover ? [cover.requestTypes.join(", ") || cover.workflowKey || "All requests", cover.actions.join(", ") || "All actions"].join(" · ") : null, substitutionReason: cover?.reason ?? null,
          workflowName: run.instance.workflowName, workflowVersion: run.instance.workflowVersion, statement, decidedAt: now,
        },
      });
      await event(run, word === "REJECT" ? "REJECTED" : word === "RETURN" ? "RETURNED" : word === "SEND_BACK" ? "SENT_BACK" : "DECIDED", { taskId: task.id, comment, data: { decision: word, statement, ...(back ? { to: back.name } : {}) } });
      await tx.auditEvent.create({
        data: {
          organizationId: run.instance.organizationId, userId: actor.id, moduleKey: run.info.moduleKey, action: word, entityType: run.instance.subjectType, entityId: recordOf(run.instance.subjectId),
          description: `${statement} ${run.info.label}, ${run.info.employeeName}. Stage: ${stage.name}.${back ? ` Back to: ${back.name}.` : ""}`,
          oldValues: { taskStatus: "PENDING", revision: run.instance.revision },
          newValues: { decision: word, comment, capacity: allowed.capacity, onBehalfOfUserId: onBehalfOf?.userId ?? null, authorityReference: allowed.authorityReference, workflowVersion: run.instance.workflowVersion },
          ipAddress: input.audit?.ipAddress ?? null, userAgent: input.audit?.userAgent ?? null, clientHostName: input.audit?.clientHostName ?? null,
        },
      });

      if (back) {
        const rounds = Object.fromEntries(run.graph.stages.map((s) => [s.key, Math.max(0, ...run.tasks.filter((t) => t.stageKey === s.key).map((t) => t.round))]));
        const next = reopenOn(run.org, run.graph, run.state, back.key, run.request, parties(run), rounds);
        for (const t of run.tasks.filter((t) => next.reopened.includes(t.stageKey ?? "") && (OPEN_TASKS as readonly string[]).includes(t.status))) await setTask(run, t, { status: "CANCELLED", decidedAt: now, decisionComment: `Sent back to "${back.name}".` });
        const facts = await run.subject.reopened?.(tx, run.instance.subjectId, { stages: run.graph.stages.filter((s) => next.reopened.includes(s.key)), graph: run.graph, actorUserId: input.actorUserId, comment, now });
        if (facts) run.request = { ...run.request, facts: { ...run.request.facts, ...facts } };
        await carryOn(run, next);
        return { ok: true, message: `Sent back to "${back.name}". What was already signed stays on record.`, outcome: next.outcome, statement };
      }
      if (input.decision !== "COMPLETE") {
        run.state = { ...run.state, ended: true };
        const outcome = input.decision === "REJECT" ? "REJECTED" : "RETURNED";
        await finish(run, outcome, comment);
        return { ok: true, message: input.decision === "REJECT" ? "Rejected. The employee will be told." : "Returned to the employee for correction.", outcome, statement };
      }

      const required = explained.required ?? 1;
      const done = run.tasks.filter((t) => t.stageKey === stage.key && t.status === "COMPLETED" && counts(run, t)).length;
      if (done < required) {
        await save(run, null);
        return { ok: true, message: `Recorded. ${required - done} more needed at this stage.`, outcome: null, statement };
      }
      for (const t of run.tasks.filter((t) => t.stageKey === stage.key && t.status === "PENDING")) await setTask(run, t, { status: "CANCELLED", decidedAt: now, decisionComment: "Enough officers have acted." });
      const next = runOn(run.org, run.graph, run.state, [{ key: stage.key, status: "DONE" }], run.request, parties(run));
      tellOthers(run, stage, `"${stage.name}" is done.`);
      if (stage.notifyEmployee && !next.outcome) tellEmployee(run, `stage:${stage.key}${pass(run, stage)}`, "EMPLOYEE_PROGRESS", { title: "Your request has moved on", message: `Your ${run.info.label}, ${run.info.detail}, has passed "${stage.name}".`, severity: "INFORMATION" });
      // The last comment is kept on the request itself, where the employee reads it.
      await carryOn(run, next, stage.privateNotes ? null : comment);
      return { ok: true, message: next.outcome ? "Recorded. This was the last stage, and the employee will be told." : "Recorded. It has moved to the next stage.", outcome: next.outcome, statement };
    }, TX);
    if (result.ok) await deliverSoon(input.organizationId);
    return result;
  } catch (error) {
    if (error instanceof WorkflowRefusal) return { ok: false, message: error.message };
    console.error("[governance] decision failed:", error);
    return { ok: false, message: "The decision could not be saved. Refresh and try again." };
  }
}

// ---------------------------------------------------------------- cancel

/** The request was withdrawn or cancelled by its own action. */
export async function cancelWorkflow(tx: Tx, input: { subjectType: string; subjectId: string; actorUserId: string; comment: string | null; message?: EmployeeMessage; now?: Date }): Promise<boolean> {
  const row = await tx.workflowInstance.findFirst({ where: { subjectType: input.subjectType, subjectId: input.subjectId, engineVersion: 2 }, select: { id: true } });
  const run = row && (await open(tx, row.id, input.actorUserId, input.now ?? new Date()));
  if (!run) return false;
  const wasOpen = !run.state.ended;
  const officers = [...new Set(run.tasks.filter((t) => t.status === "PENDING" || t.status === "COMPLETED").flatMap((t) => t.decidedByUserId ?? t.assigneeUserId ?? []))].filter((id) => id !== input.actorUserId && id !== run.info.employeeUserId);
  for (const t of run.tasks.filter((t) => (OPEN_TASKS as readonly string[]).includes(t.status))) await setTask(run, t, { status: "CANCELLED", decidedAt: run.now });
  run.state = { ...run.state, ended: true };
  // Whoever heard it was approved hears that it no longer stands. One notice each, also for HR staff who signed it.
  const managersKnew = Boolean(run.subject.tellsManagers) && !wasOpen && (run.instance.outcome === "APPROVED" || run.instance.outcome === "ACKNOWLEDGED");
  if (officers.length || managersKnew) run.messages.push({
    eventKey: `instance:${run.instance.id}:cancelled:officers`,
    topic: managersKnew ? "MANAGER_OUTCOME" : "TASK_MOVED",
    title: `${wasOpen ? "Withdrawn" : "Cancelled"}: ${run.info.label}`,
    message: `${run.info.employeeName}, ${run.info.label}, ${run.info.detail}, was ${wasOpen ? "withdrawn" : "cancelled"}.${input.comment ? ` Reason: ${input.comment}` : ""}`,
    moduleKey: run.info.moduleKey, actionUrl: run.info.actionUrl, relatedType: run.instance.subjectType, relatedId: recordOf(run.instance.subjectId),
    userIds: officers,
    capabilityCode: managersKnew ? run.subject.manageCapability : null,
    excludeUserIds: [run.info.employeeUserId, input.actorUserId].filter((id): id is string => id != null),
  });
  tellEmployee(run, "cancelled", "EMPLOYEE_OUTCOME", input.message ?? { title: "Request cancelled", message: `Your ${run.info.label}, ${run.info.detail}, was cancelled.${input.comment ? ` Reason: ${input.comment}` : ""}`, severity: "INFORMATION" });
  await event(run, "CANCELLED", { comment: input.comment, data: { afterOutcome: !wasOpen } });
  // A finished approval stays on record as approved; only the event is added.
  if (wasOpen) await save(run, "CANCELLED");
  else await enqueue(run.tx, run.instance.organizationId, run.messages);
  return true;
}

// ---------------------------------------------------------------- reassign and re-check

/** An administrator names the officer. Conflicts of interest still apply. */
export async function assignByHand(input: { taskId: string; organizationId: string; toUserId: string; actorUserId: string; reason: string; now?: Date }): Promise<{ ok: boolean; message: string }> {
  const reason = input.reason.trim();
  if (reason.length < 5) return { ok: false, message: "Say why you are assigning this by hand." };
  const result = await prisma.$transaction(async (tx) => {
    const found = await tx.workflowTask.findFirst({ where: { id: input.taskId, instance: { organizationId: input.organizationId, engineVersion: 2 } }, select: { instanceId: true } });
    const run = found && (await open(tx, found.instanceId, input.actorUserId, input.now ?? new Date()));
    const task = run?.tasks.find((t) => t.id === input.taskId);
    if (!run || !task || !isOpen(run) || !(OPEN_TASKS as readonly string[]).includes(task.status)) return { ok: false, message: "This is no longer waiting for an officer." };
    if (!(run.org.capabilityHolders.get(run.subject.manageCapability) ?? []).includes(input.actorUserId)) return { ok: false, message: "You cannot reassign this request." };
    if (run.info.employeeUserId === input.actorUserId) return { ok: false, message: "You cannot choose the officer for your own request." };
    const stage = run.graph.stages.find((s) => s.key === task.stageKey)!;
    if (stage.selector.kind === "SUBJECT") return { ok: false, message: "Only the employee can do this stage. It cannot be given to someone else." };
    const check = checkOfficer(run.org, input.toUserId, atStage(run.request, stage), excludedFor(run.graph, stage, parties(run)));
    const officer = run.org.users.get(input.toUserId);
    if (!check.ok || !officer) return { ok: false, message: `${officer?.name ?? "That person"} ${check.note}.` };
    const before = task.assigneeUserId ? run.org.users.get(task.assigneeUserId) : undefined;
    const onBehalfOf = before ? { userId: before.id, positionId: null, name: before.name, positionTitle: run.org.positions.get(seatsOf(run.org, before.id)[0] ?? "")?.title ?? null } : null;
    await setTask(run, task, { status: "CANCELLED", decidedAt: run.now, decisionComment: reason });
    const created = await addTask(run, stage, {
      status: "PENDING", assigneeUserId: officer.id, assigneeEmployeeId: officer.employeeId, assigneePositionId: seatsOf(run.org, officer.id)[0] ?? null, originalAssigneeUserId: before?.id ?? null, capacity: "MANUAL", isOverride: true, overrideReason: reason,
      explanation: json({ trace: [{ step: "MANUAL", officer: officer.name, ok: true, note: `Assigned by ${run.org.users.get(input.actorUserId)?.name ?? "an administrator"}: ${reason}` }], required: (task.explanation as Explanation | null)?.required ?? 1, onBehalfOf } satisfies Explanation),
    });
    await event(run, "ASSIGNED_BY_HAND", { taskId: created.id, comment: reason, data: { from: before?.id ?? null, to: officer.id } });
    await tx.auditEvent.create({ data: { organizationId: input.organizationId, userId: input.actorUserId, moduleKey: run.info.moduleKey, action: "REASSIGN", entityType: run.instance.subjectType, entityId: recordOf(run.instance.subjectId), description: `Assigned "${stage.name}" of ${run.info.label} to ${officer.name} by hand. ${reason}`, oldValues: { assigneeUserId: before?.id ?? null }, newValues: { assigneeUserId: officer.id, reason } } });
    tellOfficer(run, created, stage, { userId: officer.id, employeeId: officer.employeeId, positionId: null, name: officer.name, positionTitle: null, capacity: "MANUAL", capabilityCode: null, onBehalfOf: null, coverageId: null, authorityReference: null });
    await save(run, null);
    return { ok: true, message: `Assigned to ${officer.name}.` };
  }, TX).catch((error) => {
    if (error instanceof WorkflowRefusal) return { ok: false, message: error.message };
    throw error;
  });
  if (result.ok) await deliverSoon(input.organizationId);
  return result;
}

/**
 * Check the open stages of one request against today's structure, authority
 * and availability. Finished decisions are never touched.
 */
export async function recheckWorkflow(instanceId: string, options: { reason?: string; force?: boolean; actorUserId?: string | null; now?: Date } = {}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const run = await open(tx, instanceId, options.actorUserId ?? null, options.now ?? new Date());
    if (!run || !isOpen(run)) return false;
    const before = run.tasks.map((t) => `${t.id}:${t.status}:${t.escalatedAt?.getTime()}`).join();
    const finished: { key: string; status: "DONE" | "SKIPPED" }[] = [];
    let needsReview = false;
    for (const stage of run.graph.stages.filter((s) => run.state.stages[s.key] === "ACTIVE")) {
      const pending = run.tasks.filter((t) => t.stageKey === stage.key && t.status === "PENDING");
      const excluded = excludedFor(run.graph, stage, parties(run));
      if (stage.independent && run.request.initiatorUserId) excluded.add(run.request.initiatorUserId);
      const usable = pending.length > 0 && pending.every((t) =>
        t.assigneeUserId
          ? checkActor(run.org, t.assigneeUserId, [], { assigneeUserId: t.assigneeUserId, capabilityCode: null, delegationId: t.delegationId, capacity: (t.capacity ?? "PRIMARY") as Capacity, onBehalfOfUserId: t.originalAssigneeUserId, authorityReference: t.authorityReference }, { action: stage.action as HumanAction, request: atStage(run.request, stage) }, excluded).ok
          : (run.org.capabilityHolders.get(t.capabilityCode ?? "") ?? []).some((id) => checkOfficer(run.org, id, atStage(run.request, stage), excluded).ok));
      // Waited too long: the next eligible officer gets it, once.
      const late = usable && !options.force && stage.selector.kind !== "SUBJECT" && stage.escalateAfterHours != null && pending.every((t) => t.assigneeUserId && !t.escalatedAt && t.dueAt && t.dueAt <= run.now);
      if (late) {
        const onward = planStage(run.org, run.graph, stage, run.request, parties(run), new Set(pending.map((t) => t.assigneeUserId!)));
        if (onward.kind === "ASSIGN") {
          await savePlan(run, onward, `No answer within ${stage.escalateAfterHours} hours.`);
          for (const t of run.tasks.filter((t) => t.stageKey === stage.key && t.status === "PENDING")) await setTask(run, t, { escalatedAt: run.now });
        } else if (onward.kind === "PASS_OVER" && onward.approver) {
          // Next up is whoever approves it anyway, so it moves on. The record says this part was not done.
          await savePlan(run, { ...onward, reason: `No answer within ${stage.escalateAfterHours} hours. It went on to ${onward.approver.name}, who approves it.` });
          finished.push({ key: stage.key, status: "SKIPPED" });
        } else for (const t of pending) await setTask(run, t, { escalatedAt: run.now });
        await event(run, "ESCALATED", { comment: `No answer within ${stage.escalateAfterHours} hours.`, data: { moved: onward.kind === "ASSIGN" || Boolean(onward.kind === "PASS_OVER" && onward.approver) } });
        continue;
      }
      if (usable && !options.force && pending.some((t) => t.escalatedAt)) continue;
      // Named by hand: stays until that officer can no longer act.
      if (usable && !options.force && pending.some((t) => t.capacity === "MANUAL")) continue;
      const plan = planStage(run.org, run.graph, stage, run.request, parties(run));
      if (usable && !options.force) {
        const covering = pending.some((t) => t.capacity !== "PRIMARY" && t.capacity !== "GROUP" && t.capacity !== "POOL");
        const first = plan.kind === "ASSIGN" ? plan.officers[0] : undefined;
        const back = covering && first?.capacity === "PRIMARY" && pending.some((t) => t.originalAssigneeUserId === first.userId);
        if (back && !run.org.policy.returnToPrimary) continue;
        // Only an absence moved this before, or only the structure changed now.
        if (!back) {
          const moved = first && !pending.some((t) => t.assigneeUserId === first.userId);
          if (!moved && plan.kind === "ASSIGN") { await savePlanIfDifferent(run, plan, options.reason ?? null); continue; }
          if (run.org.policy.pendingOnChange === "RETAIN") continue;
          if (run.org.policy.pendingOnChange === "MANUAL") { needsReview = true; continue; }
        }
      }
      await savePlan(run, plan, options.reason ?? "The responsible officer changed.");
      if (plan.kind === "PASS_OVER") finished.push({ key: stage.key, status: "SKIPPED" });
      if (plan.kind === "CONSOLIDATE") finished.push({ key: stage.key, status: "DONE" });
    }
    if (needsReview && !(await tx.workflowEvent.findFirst({ where: { instanceId, eventType: "REVIEW_NEEDED", createdAt: { gte: new Date(run.now.getTime() - 7 * 86_400_000) } }, select: { id: true } }))) {
      await event(run, "REVIEW_NEEDED", { comment: options.reason ?? "The organisation changed while this was waiting." });
    }
    if (finished.length) { await carryOn(run, runOn(run.org, run.graph, run.state, finished, run.request, parties(run))); return true; }
    if (run.tasks.map((t) => `${t.id}:${t.status}:${t.escalatedAt?.getTime()}`).join() === before) return false;
    await save(run, null);
    return true;
  }, TX);
}

async function savePlanIfDifferent(run: Run, plan: Extract<StagePlan, { kind: "ASSIGN" }>, why: string | null) {
  const pending = run.tasks.filter((t) => t.stageKey === plan.stage.key && t.status === "PENDING");
  const decided = new Set(run.tasks.filter((t) => t.stageKey === plan.stage.key && t.status === "COMPLETED" && counts(run, t)).map((t) => t.decidedByUserId));
  const who = plan.officers.filter((o) => !decided.has(o.userId)).map((o) => o.userId ?? o.capabilityCode).sort().join();
  if (pending.map((t) => t.assigneeUserId ?? t.capabilityCode).sort().join() !== who) await savePlan(run, plan, why);
}

/** Every open request in an organisation, after a change or once a day. */
export async function recheckOpenWorkflows(options: { organizationId?: string; reason?: string; now?: Date } = {}): Promise<{ checked: number; moved: number; failed: number }> {
  const rows = await prisma.workflowInstance.findMany({ where: { engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, ...(options.organizationId ? { organizationId: options.organizationId } : {}) }, select: { id: true, organizationId: true } });
  const result = { checked: rows.length, moved: 0, failed: 0 };
  for (const row of rows) {
    try {
      if (await recheckWorkflow(row.id, { reason: options.reason, now: options.now })) result.moved += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`[governance] re-check of ${row.id} failed:`, error);
    }
  }
  if (result.moved) await deliverOrganisations([...new Set(rows.map((r) => r.organizationId))]);
  return result;
}

async function deliverOrganisations(ids: string[]) {
  for (const id of ids) await deliverSoon(id);
}
