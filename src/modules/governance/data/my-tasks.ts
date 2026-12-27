/** Waiting work on the governance engine: whose it is, and why. */
import { arrange } from "@/src/modules/governance/lib/graph-edit";
import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import { CHANGE_LABEL, LEAVE_CHANGE, type ChangeKind } from "@/src/modules/governance/services/leave-change-subject";
import { workflowSubject } from "@/src/modules/governance/services/subjects";
import { inDates, mayReject, type GraphState, type WorkflowGraph } from "@/src/modules/governance/lib/model";

export type GovernedTask = {
  taskId: string;
  instanceId: string;
  subjectType: string;
  subjectId: string;
  /** The leave request this belongs to, for leave and for changes to leave. */
  leaveRequestId: string | null;
  /** "Change of leave dates", when it is not the request itself. */
  changeLabel: string | null;
  stageName: string;
  action: string;
  sequence: number;
  held: boolean;
  assigneeUserId: string | null;
  capabilityCode: string | null;
  capacity: string;
  onBehalfOfName: string | null;
  authorityReference: string | null;
  /** assigned | cover (I hold temporary authority for the officer) | pool | null (not mine). */
  mine: "assigned" | "cover" | "pool" | null;
  escalated: boolean;
  byHand: boolean;
  since: Date;
  dueAt: Date | null;
  /** The last line of the trace that chose this officer. */
  why: string | null;
};

type Viewer = { userId: string; organizationId: string; permissions: readonly string[] };
type Explanation = { trace?: { ok: boolean; note: string }[]; note?: string; onBehalfOf?: { name: string } | null } | null;

/**
 * Open tasks. `mine` covers tasks assigned to the viewer, their permission
 * pools, and tasks of an officer they hold live temporary authority for.
 * The decision itself is checked again by the engine.
 */
export async function listGovernedTasks(viewer: Viewer, scope: "mine" | "all", subjectIds?: string[]): Promise<GovernedTask[]> {
  // Home, To do and the menu counts ask for the full list several times over: read it once per request.
  return subjectIds ? loadGovernedTasks(viewer, scope, subjectIds) : allGovernedTasks(viewer.userId, viewer.organizationId, viewer.permissions.join(","), scope);
}

const allGovernedTasks = requestCache((userId: string, organizationId: string, permissions: string, scope: "mine" | "all") =>
  loadGovernedTasks({ userId, organizationId, permissions: permissions ? permissions.split(",") : [] }, scope));

async function loadGovernedTasks(viewer: Viewer, scope: "mine" | "all", subjectIds?: string[]): Promise<GovernedTask[]> {
  const now = new Date();
  const covers = (await prisma.workflowDelegation.findMany({ where: { organizationId: viewer.organizationId, toUserId: viewer.userId, kind: "DELEGATION", revokedAt: null }, select: { fromUserId: true, startsOn: true, endsOn: true, requestTypes: true } })).filter((c) => inDates(now, c.startsOn, c.endsOn));
  const coveredIds = [...new Set(covers.map((c) => c.fromUserId))];
  const me = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { employeeId: true } });
  // A change to approved leave has its own workflow but is shown with its leave.
  const changes = await prisma.leaveChangeRequest.findMany({ where: { organizationId: viewer.organizationId, status: "PENDING", ...(subjectIds ? { OR: [{ leaveRequestId: { in: subjectIds } }, { id: { in: subjectIds } }] } : {}) }, select: { id: true, kind: true, leaveRequestId: true } });
  const tasks = await prisma.workflowTask.findMany({
    where: {
      status: { in: ["PENDING", "HELD"] },
      instance: { organizationId: viewer.organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, ...(subjectIds ? { subjectId: { in: [...subjectIds, ...changes.map((c) => c.id)] } } : {}) },
      ...(scope === "all" ? {} : { status: "PENDING" as const, OR: [{ assigneeUserId: { in: [viewer.userId, ...coveredIds] } }, { assigneeUserId: null, capabilityCode: { in: [...viewer.permissions] } }] }),
    },
    include: { instance: { select: { subjectType: true, subjectId: true, subjectEmployeeId: true } } },
    orderBy: { activatedAt: "asc" },
  });
  return tasks.flatMap((t): GovernedTask[] => {
    const own = t.instance.subjectEmployeeId != null && t.instance.subjectEmployeeId === me?.employeeId;
    // On their own request a person only does the stages meant for them.
    const mine = own ? (t.status === "PENDING" && t.capacity === "EMPLOYEE" && t.assigneeUserId === viewer.userId ? "assigned" : null) : t.status !== "PENDING" ? null : t.assigneeUserId === viewer.userId ? "assigned" : t.assigneeUserId && coveredIds.includes(t.assigneeUserId) ? "cover" : !t.assigneeUserId && t.capabilityCode && viewer.permissions.includes(t.capabilityCode) ? "pool" : null;
    if (scope === "mine" && !mine) return [];
    const e = t.explanation as Explanation;
    const change = t.instance.subjectType === LEAVE_CHANGE ? changes.find((c) => c.id === t.instance.subjectId) : undefined;
    return [{
      leaveRequestId: t.instance.subjectType === "LeaveRequest" ? t.instance.subjectId : (change?.leaveRequestId ?? null),
      changeLabel: change ? CHANGE_LABEL[change.kind as ChangeKind] : null,
      taskId: t.id, instanceId: t.instanceId, subjectType: t.instance.subjectType, subjectId: t.instance.subjectId, stageName: t.label ?? "Stage", action: t.action, sequence: t.sequence, held: t.status === "HELD",
      assigneeUserId: t.assigneeUserId, capabilityCode: t.capabilityCode, capacity: t.capacity ?? "PRIMARY", onBehalfOfName: e?.onBehalfOf?.name ?? null, authorityReference: t.authorityReference,
      mine, escalated: t.capacity === "SUPERIOR" || t.escalatedAt != null, byHand: t.capacity === "MANUAL", since: t.activatedAt ?? t.createdAt, dueAt: t.dueAt, why: e?.trace?.filter((s) => s.ok).at(-1)?.note ?? e?.note ?? null,
    }];
  });
}

/** Leave requests waiting on the viewer (or on anyone, for leave managers). */
export async function governedLeaveIds(viewer: Viewer, scope: "mine" | "all"): Promise<string[]> {
  return [...new Set((await listGovernedTasks(viewer, scope)).flatMap((t) => t.leaveRequestId ?? []))];
}

const SEES_DOCUMENTS = new Set(["APPROVE", "RECOMMEND", "REVIEW", "VERIFY", "CERTIFY", "PROCESS", "EVALUATE", "MODERATE", "RECORD"]);

/**
 * What an officer's part in a leave request lets them open. Only a live or
 * completed part counts: once a task moves to someone else, access ends.
 * Supporting documents stay closed to people who only acknowledge or advise.
 */
export async function governedLeaveAccess(viewer: Viewer, leaveRequestId: string): Promise<{ request: boolean; documents: boolean }> {
  const changes = await prisma.leaveChangeRequest.findMany({ where: { leaveRequestId, organizationId: viewer.organizationId }, select: { id: true } });
  const [open, decided] = await Promise.all([
    listGovernedTasks(viewer, "mine", [leaveRequestId]),
    prisma.workflowDecision.findMany({ where: { actorUserId: viewer.userId, instance: { subjectType: { in: ["LeaveRequest", LEAVE_CHANGE] }, subjectId: { in: [leaveRequestId, ...changes.map((c) => c.id)] }, organizationId: viewer.organizationId, engineVersion: 2 } }, select: { stageAction: true } }),
  ]);
  const actions = [...open.map((t) => t.action), ...decided.map((d) => d.stageAction)];
  return { request: actions.length > 0, documents: actions.some((a) => SEES_DOCUMENTS.has(a)) };
}

/** Everyone whose leave request the viewer has or had a part in. */
export async function governedLeaveEmployees(viewer: Viewer): Promise<string[]> {
  const [open, decided] = await Promise.all([
    listGovernedTasks(viewer, "mine"),
    prisma.workflowDecision.findMany({ where: { actorUserId: viewer.userId, instance: { organizationId: viewer.organizationId, subjectType: { in: ["LeaveRequest", LEAVE_CHANGE] } } }, select: { instance: { select: { subjectEmployeeId: true } } } }),
  ]);
  const requests = await prisma.leaveRequest.findMany({ where: { id: { in: open.flatMap((t) => t.leaveRequestId ?? []) } }, select: { employeeId: true } });
  return [...new Set([...requests.map((r) => r.employeeId), ...decided.flatMap((d) => d.instance.subjectEmployeeId ?? [])])];
}

export type GovernedStage = {
  key: string; name: string; action: string;
  /** The employee does this one. */
  own: boolean;
  status: "WAITING" | "CURRENT" | "HELD" | "DONE" | "SKIPPED";
  officers: { taskId: string; name: string; positionTitle: string | null; capacity: string; onBehalfOfName: string | null; canAct: boolean; /** False for the employee's own stages. */ canReassign: boolean; since: string }[];
  statements: { text: string; comment: string | null; at: string }[];
  trace: { step: string; officer: string | null; ok: boolean; note: string }[];
  note: string | null;
  heldTaskId: string | null;
};
export type GovernedRequest = {
  instanceId: string; startedAt: string; workflowName: string; version: number | null; status: string; outcome: string | null;
  stages: GovernedStage[];
  history: { id: string; text: string; by: string | null; at: string; comment: string | null }[];
  employeeNotified: { at: string; delivered: boolean } | null;
  /** The task the viewer can decide now. */
  act: { taskId: string; action: string; stageName: string; canReject: boolean; /** The employee doing their own stage cannot return their own request. */ canReturn: boolean; /** Earlier stages it may go back to. */ sendBackTo: { key: string; name: string }[]; needsNote: boolean; needsDocument: boolean; /** Notes stay with the officers. */ privateNotes: boolean; /** It is the viewer's own request. */ own: boolean; capacity: string; onBehalfOfName: string | null; authorityReference: string | null } | null;
  /** Leave managers: tasks that can be given to someone by hand. */
  canReassign: boolean;
};

const EVENT_TEXT: Record<string, string> = {
  STARTED: "Submitted", RESUBMITTED: "Resubmitted after correction", ASSIGNED: "Sent to an officer", REASSIGNED: "Moved to another officer", ASSIGNED_BY_HAND: "Assigned by hand", DECIDED: "Signed", REJECTED: "Rejected", RETURNED: "Returned for correction", SENT_BACK: "Sent back to an earlier stage",
  HELD: "Put on hold", SKIPPED: "Stage passed over", CONSOLIDATED: "Earlier signature used", NOTIFIED: "Notice sent", ESCALATED: "Escalated", REVIEW_NEEDED: "Needs review", COMPLETED: "Completed", CANCELLED: "Cancelled", EMPLOYEE_NOTIFIED: "Employee told",
};

export async function getGovernedRequest(viewer: Viewer, subjectType: string, subjectId: string, canReassign: boolean, options: { /** The employee is not told who did a stage whose notes are private. */ hideReviewers?: boolean } = {}): Promise<GovernedRequest | null> {
  const instance = await prisma.workflowInstance.findFirst({
    where: { subjectType, subjectId, organizationId: viewer.organizationId, engineVersion: 2 },
    include: { definition: { select: { name: true, graph: true, templateVersion: true } }, tasks: { orderBy: { sequence: "asc" } }, events: { orderBy: { createdAt: "asc" } }, decisions: { orderBy: { decidedAt: "asc" } } },
  });
  if (!instance?.definition.graph) return null;
  const mine = new Map((await listGovernedTasks(viewer, "mine", [subjectId])).map((t) => [t.taskId, t]));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set([...instance.tasks.flatMap((t) => t.assigneeUserId ?? []), ...instance.events.flatMap((e) => e.actorUserId ?? [])])] } }, select: { id: true, firstName: true, lastName: true } });
  const seats = await prisma.position.findMany({ where: { id: { in: instance.tasks.flatMap((t) => t.assigneePositionId ?? []) } }, select: { id: true, title: true } });
  const name = (id: string | null) => { const u = users.find((x) => x.id === id); return u ? `${u.firstName} ${u.lastName}` : null; };
  const ended = instance.completedAt != null;

  const graph = instance.definition.graph as unknown as WorkflowGraph;
  const since = (instance.contextSnapshot as { state?: GraphState } | null)?.state?.since ?? {};
  // Notes marked private stay with the officers and leave managers. The reason
  // for a rejection or a return is always the employee's to read.
  const me = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { employeeId: true } });
  const own = instance.subjectEmployeeId != null && instance.subjectEmployeeId === me?.employeeId;
  const seesNotes = !own && (canReassign || mine.size > 0 || instance.decisions.some((d) => d.actorUserId === viewer.userId));
  const privateKeys = new Set(graph.stages.filter((s) => s.privateNotes).map((s) => s.key));
  const noteOf = (stageKey: string | null, decision: string, actorUserId: string | null, comment: string | null) => (comment && stageKey && privateKeys.has(stageKey) && !["REJECT", "RETURN"].includes(decision) && !seesNotes && actorUserId !== viewer.userId ? "A private note was written." : comment);

  const hidden = (key: string | null) => own && options.hideReviewers === true && key != null && privateKeys.has(key);
  // Finishing a private stage also sends the request on, which would give them away.
  const behind = new Set(instance.decisions.filter((d) => hidden(d.stageKey)).map((d) => d.actorUserId as string | null));
  const subject = workflowSubject(subjectType);

  // In the order they happen, whatever order they were added in.
  const { spots } = arrange(graph);
  const inOrder = [...graph.stages].sort((a, b) => spots.get(a.key)!.row - spots.get(b.key)!.row || spots.get(a.key)!.column - spots.get(b.key)!.column);
  const stages = inOrder.flatMap((stage): GovernedStage[] => {
    const all = instance.tasks.filter((t) => t.stageKey === stage.key);
    // After it was sent back, only this time through says where the stage stands.
    const tasks = all.filter((t) => t.round > (since[stage.key] ?? 0));
    const pending = tasks.filter((t) => t.status === "PENDING");
    const last = tasks.at(-1);
    const signed = instance.decisions.filter((d) => d.stageKey === stage.key);
    const status = pending.length ? "CURRENT" : last?.status === "HELD" ? "HELD" : signed.some((d) => tasks.some((t) => t.id === d.taskId)) || last?.status === "COMPLETED" ? "DONE" : last?.status === "SKIPPED" ? "SKIPPED" : "WAITING";
    // A branch that was never taken is left out once the request is finished.
    if (ended && status === "WAITING") return [];
    const e = last?.explanation as (Explanation & { trace?: GovernedStage["trace"] }) | undefined;
    return [{
      key: stage.key, name: stage.name, action: stage.action, own: stage.selector.kind === "SUBJECT", status,
      officers: pending.map((t) => ({ taskId: t.id, ...(hidden(stage.key) ? { name: "A reviewer", positionTitle: null, capacity: "PRIMARY", onBehalfOfName: null } : { name: name(t.assigneeUserId) ?? "Anyone with the permission", positionTitle: seats.find((s) => s.id === t.assigneePositionId)?.title ?? null, capacity: t.capacity ?? "PRIMARY", onBehalfOfName: (t.explanation as Explanation)?.onBehalfOf?.name ?? null }), canAct: mine.has(t.id), canReassign: t.capacity !== "EMPLOYEE", since: (t.activatedAt ?? t.createdAt).toISOString() })),
      statements: signed.map((d) => ({ text: hidden(d.stageKey) ? "Completed by a reviewer." : d.statement, comment: noteOf(d.stageKey, d.decision, d.actorUserId, d.comment), at: d.decidedAt.toISOString() })),
      trace: hidden(stage.key) ? [] : (e?.trace ?? []), note: hidden(stage.key) ? null : (e?.note ?? null), heldTaskId: last?.status === "HELD" && stage.selector.kind !== "SUBJECT" ? last.id : null,
    }];
  });
  const told = instance.events.findLast((e) => e.eventType === "EMPLOYEE_NOTIFIED");
  const act = instance.tasks.find((t) => t.status === "PENDING" && mine.has(t.id));
  const my = act && mine.get(act.id);
  const at = act && graph.stages.find((s) => s.key === act.stageKey);
  const done = (key: string) => stages.find((s) => s.key === key)?.status === "DONE";
  return {
    instanceId: instance.id, startedAt: instance.startedAt.toISOString(), workflowName: instance.definition.name, version: instance.definition.templateVersion, status: instance.status, outcome: instance.outcome, stages,
    history: instance.events.map((e) => ({ e, secret: hidden(instance.tasks.find((t) => t.id === e.taskId)?.stageKey ?? null) })).map(({ e, secret }) => ({ id: e.id, text: !secret && typeof (e.data as { statement?: unknown } | null)?.statement === "string" ? (e.data as { statement: string }).statement : (EVENT_TEXT[e.eventType] ?? e.eventType), by: secret || (e.eventType !== "DECIDED" && behind.has(e.actorUserId)) ? null : name(e.actorUserId), at: e.createdAt.toISOString(), comment: secret ? null : noteOf(instance.tasks.find((t) => t.id === e.taskId)?.stageKey ?? null, String((e.data as { decision?: unknown } | null)?.decision ?? ""), e.actorUserId, e.comment) })),
    employeeNotified: told ? { at: told.createdAt.toISOString(), delivered: (told.data as { delivered?: boolean } | null)?.delivered !== false } : null,
    act: act && my ? { taskId: act.id, action: act.action, stageName: act.label ?? "Stage", canReject: !subject.sendBackOnly && mayReject(act.action), canReturn: !subject.sendBackOnly && !own, sendBackTo: own ? [] : graph.stages.filter((s) => at?.sendBackTo?.includes(s.key) && done(s.key)).map((s) => ({ key: s.key, name: s.name })), needsNote: at?.needsNote === true, needsDocument: at?.needsDocument === true, privateNotes: at?.privateNotes === true, own, capacity: my.mine === "cover" ? "TEMPORARY" : my.capacity, onBehalfOfName: my.mine === "cover" ? name(act.assigneeUserId) : my.onBehalfOfName, authorityReference: act.authorityReference } : null,
    canReassign: canReassign && !ended,
  };
}
