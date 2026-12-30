/**
 * What a module needs to put its requests on the engine: which policy applies,
 * and which time through a request is on. A request sent again after correction
 * gets a route of its own: "<id>", then "<id>#2" and so on.
 */
import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { getGovernedRequest, listGovernedTasks, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { recordOf } from "@/src/modules/governance/lib/rounds";
import type { Tx } from "@/src/modules/governance/services/subjects";
import { chooseWorkflow, loadPublished } from "@/src/modules/governance/services/templates";

type Viewer = { userId: string; organizationId: string; permissions: readonly string[] };

/** The policy for this person's request. Null = this kind has none yet. */
export async function policyFor(organizationId: string, employeeId: string, requestType: string, at = new Date()): Promise<{ ok: true; definitionId: string | null } | { ok: false; message: string }> {
  const [org, published] = await Promise.all([loadOrgSnapshot(organizationId), loadPublished(organizationId)]);
  const chosen = chooseWorkflow(org, published, employeeId, requestType, at);
  if (chosen.status === "CONFLICT") return { ok: false, message: `${chosen.message} Ask an administrator to fix it in Settings → Approvals.` };
  return { ok: true, definitionId: chosen.status === "FOUND" ? chosen.definitionId : null };
}

export async function latestRound(db: Tx | typeof prisma, subjectType: string, recordId: string) {
  return db.workflowInstance.findFirst({
    where: { subjectType, engineVersion: 2, OR: [{ subjectId: recordId }, { subjectId: { startsWith: `${recordId}#` } }] },
    orderBy: { startedAt: "desc" }, select: { subjectId: true, completedAt: true },
  });
}

export async function nextRound(tx: Tx, subjectType: string, recordId: string): Promise<{ subjectId: string; resubmissionOfSubjectId: string | null }> {
  const n = await tx.workflowInstance.count({ where: { subjectType, OR: [{ subjectId: recordId }, { subjectId: { startsWith: `${recordId}#` } }] } });
  return { subjectId: n ? `${recordId}#${n + 1}` : recordId, resubmissionOfSubjectId: (await latestRound(tx, subjectType, recordId))?.subjectId ?? null };
}

export type Waiting = { recordId: string; stageName: string; since: Date; /** Who has it, by name. Null = a group. */ who: string | null; capabilityCode: string | null };

/** This kind of request waiting on the viewer, or on anyone. */
export async function waitingRequests(viewer: Viewer, subjectType: string, scope: "mine" | "all"): Promise<Waiting[]> {
  const tasks = (await listGovernedTasks(viewer, scope)).filter((t) => t.subjectType === subjectType);
  const users = await prisma.user.findMany({ where: { id: { in: tasks.flatMap((t) => t.assigneeUserId ?? []) } }, select: { id: true, firstName: true, lastName: true } });
  return tasks.map((t) => {
    const u = users.find((x) => x.id === t.assigneeUserId);
    return { recordId: recordOf(t.subjectId), stageName: t.stageName, since: t.since, who: u ? `${u.firstName} ${u.lastName}` : null, capabilityCode: t.capabilityCode };
  });
}

/** Whether the viewer has, or had, a part in deciding this request. */
export async function hasPart(viewer: Viewer, subjectType: string, recordId: string): Promise<boolean> {
  if ((await waitingRequests(viewer, subjectType, "mine")).some((w) => w.recordId === recordId)) return true;
  return (await prisma.workflowDecision.count({ where: { actorUserId: viewer.userId, instance: { organizationId: viewer.organizationId, subjectType, OR: [{ subjectId: recordId }, { subjectId: { startsWith: `${recordId}#` } }] } } })) > 0;
}

export type RouteView = { workflow: GovernedRequest; people: { id: string; name: string }[] };

/** The route as its page shows it, with the people it can be given to by hand. */
export async function routeView(viewer: Viewer, subjectType: string, subjectId: string, manages: boolean): Promise<RouteView | null> {
  const workflow = await getGovernedRequest(viewer, subjectType, subjectId, manages);
  if (!workflow) return null;
  const people = workflow.canReassign ? await prisma.user.findMany({ where: { organizationId: viewer.organizationId, isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }) : [];
  return { workflow, people: people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })) };
}
