/**
 * The exception queue: requests nobody can sign, plus those that need a look.
 * A request only shows to people who may name an officer for that kind of
 * request, and never to the person it is about.
 */
import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { WorkflowGraph } from "@/src/modules/governance/lib/model";
import { managedSubjectTypes, workflowSubject } from "@/src/modules/governance/services/subjects";

export type ExceptionKind = "HELD" | "REVIEW" | "LATE";
export type ExceptionRow = {
  key: string; instanceId: string; kind: ExceptionKind;
  employeeName: string; label: string; detail: string; href: string;
  stageName: string; reason: string; since: string;
  /** Who it is with, when somebody has it. */
  officer: string | null;
  /** Null when only the employee can do this stage. */
  assignTaskId: string | null;
};
export type ExceptionViewer = { userId: string; organizationId: string; employeeId: string | null; permissions: readonly string[] };

const ORDER: Record<ExceptionKind, number> = { HELD: 0, REVIEW: 1, LATE: 2 };

export const mayWorkExceptions = (permissions: readonly string[]) => managedSubjectTypes(permissions).length > 0;

function openFor(viewer: ExceptionViewer) {
  return {
    organizationId: viewer.organizationId, engineVersion: 2, subjectType: { in: managedSubjectTypes(viewer.permissions) },
    // A manager never sorts out who signs their own request.
    ...(viewer.employeeId ? { OR: [{ subjectEmployeeId: null }, { subjectEmployeeId: { not: viewer.employeeId } }] } : {}),
  };
}

export async function listExceptions(viewer: ExceptionViewer, now = new Date()): Promise<ExceptionRow[]> {
  const instances = await prisma.workflowInstance.findMany({
    where: { ...openFor(viewer), status: { in: ["ACTIVE", "HELD"] }, AND: [{ OR: [{ tasks: { some: { status: "HELD" } } }, { tasks: { some: { status: "PENDING", OR: [{ escalatedAt: { not: null } }, { dueAt: { lt: now } }] } } }, { events: { some: { eventType: "REVIEW_NEEDED" } } }] }] },
    orderBy: { startedAt: "asc" }, take: 300,
    include: { definition: { select: { graph: true } }, tasks: { where: { status: { in: ["HELD", "PENDING"] } }, orderBy: { sequence: "asc" } }, events: { where: { eventType: "REVIEW_NEEDED" }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  const users = await prisma.user.findMany({ where: { id: { in: instances.flatMap((i) => i.tasks.flatMap((t) => t.assigneeUserId ?? [])) } }, select: { id: true, firstName: true, lastName: true } });
  const nameOf = (id: string | null) => { const u = users.find((x) => x.id === id); return u ? `${u.firstName} ${u.lastName}` : null; };
  const rows = await Promise.all(instances.map(async (instance): Promise<ExceptionRow[]> => {
    const review = instance.events[0];
    const found = instance.tasks.flatMap((t): { task: typeof t; kind: ExceptionKind; reason: string; since: Date }[] => {
      const started = t.activatedAt ?? t.createdAt;
      if (t.status === "HELD") return [{ task: t, kind: "HELD", reason: (t.explanation as { note?: string } | null)?.note ?? "Nobody eligible can sign this now.", since: started }];
      if (review && review.createdAt > started) return [{ task: t, kind: "REVIEW", reason: review.comment ?? "The organisation changed while this was waiting. Check the officer is still right.", since: review.createdAt }];
      if (t.dueAt && t.dueAt < now) return [{ task: t, kind: "LATE", reason: "No answer in time, and there is no other officer to ask.", since: t.dueAt }];
      return [];
    });
    if (!found.length) return [];
    const info = await workflowSubject(instance.subjectType).load(prisma, instance.subjectId);
    if (!info?.open) return [];
    const stages = (instance.definition.graph as unknown as WorkflowGraph | null)?.stages ?? [];
    return found.map(({ task, kind, reason, since }) => ({
      key: task.id, instanceId: instance.id, kind, employeeName: info.employeeName, label: info.label, detail: info.detail, href: info.actionUrl,
      stageName: task.label ?? "Stage", reason, since: since.toISOString(),
      officer: task.status === "PENDING" ? (nameOf(task.assigneeUserId) ?? "Anyone with the permission") : null,
      assignTaskId: stages.find((s) => s.key === task.stageKey)?.selector.kind === "SUBJECT" ? null : task.id,
    }));
  }));
  return rows.flat().sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.since.localeCompare(b.since));
}

/** People who could be named. The engine still checks the one chosen. */
export async function assignablePeople(organizationId: string): Promise<{ id: string; name: string }[]> {
  const people = await prisma.user.findMany({ where: { organizationId, isActive: true, OR: [{ employee: null }, { employee: staffOnlyEmployeeWhere() }] }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } });
  return people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` }));
}
