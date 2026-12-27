/**
 * Work that follows from a workflow but is not a stage waiting for a signature:
 * the viewer's own returned leave, requests nobody can sign, and appraisal
 * follow-ups. One list for the inbox and Home's Needs you.
 */
import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import { formatDisplayDate } from "@/src/lib/format";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { listExceptions, mayWorkExceptions } from "@/src/modules/governance/data/exceptions";

export type WorkflowTodo = { key: string; kind: "RETURNED" | "HELD" | "FOLLOW_UP"; title: string; detail: string; href: string; at: string; dueOn: string | null };

/** A returned request stays here this long, unless it is corrected first. */
const RETURNED_DAYS = 30;

export const listWorkflowTodos = requestCache(async (userId: string, organizationId: string, employeeId: string | null, permissionList: string): Promise<WorkflowTodo[]> => {
  const permissions = permissionList.split(" "), now = new Date();
  const [returned, held, followUps] = await Promise.all([
    employeeId ? returnedLeave(organizationId, employeeId, now) : [],
    mayWorkExceptions(permissions) ? listExceptions({ userId, organizationId, employeeId, permissions }, now) : [],
    prisma.appraisalFollowUp.findMany({
      where: { ownerUserId: userId, doneAt: null, dueOn: { lte: new Date(now.getTime() + 7 * 86_400_000) }, appraisal: { stage: { not: "CANCELLED" }, employee: { organizationId, isArchived: false } } },
      orderBy: { dueOn: "asc" }, take: 20,
      select: { id: true, title: true, dueOn: true, appraisalId: true, appraisal: { select: { employee: { select: { firstName: true, lastName: true } } } } },
    }),
  ]);
  const stuck = held.filter((r) => r.kind === "HELD");
  return [
    ...returned.map((r): WorkflowTodo => ({ key: `returned:${r.id}`, kind: "RETURNED", title: `Correct your ${leaveRequestTypeName(r)}`, detail: `${formatDisplayDate(r.startDate)} to ${formatDisplayDate(r.endDate)} was sent back to you`, href: `/people/leave/${r.id}`, at: r.updatedAt.toISOString(), dueOn: r.startDate.toISOString().slice(0, 10) })),
    // One line however many there are, so a wide change cannot bury everything else.
    ...(stuck.length ? [{ key: `held:${stuck.map((r) => r.key).sort().at(-1)}:${stuck.length}`, kind: "HELD" as const, title: stuck.length === 1 ? `Nobody can sign ${stuck[0]!.employeeName}'s request` : `${stuck.length} requests nobody can sign`, detail: stuck.length === 1 ? `${stuck[0]!.label} is on hold at "${stuck[0]!.stageName}"` : "On hold until an officer is chosen", href: "/governance/exceptions", at: stuck[0]!.since, dueOn: null }] : []),
    ...followUps.map((f): WorkflowTodo => ({ key: `follow-up:${f.id}`, kind: "FOLLOW_UP", title: `Follow up with ${f.appraisal.employee.firstName} ${f.appraisal.employee.lastName}`, detail: f.title, href: `/appraisals/${f.appraisalId}`, at: f.dueOn.toISOString(), dueOn: f.dueOn.toISOString().slice(0, 10) })),
  ];
});

async function returnedLeave(organizationId: string, employeeId: string, now: Date) {
  const rows = await prisma.leaveRequest.findMany({
    where: { organizationId, employeeId, status: "RETURNED", updatedAt: { gte: new Date(now.getTime() - RETURNED_DAYS * 86_400_000) } },
    orderBy: { updatedAt: "desc" }, take: 10, select: { id: true, startDate: true, endDate: true, updatedAt: true, leaveTypeLabel: true, leaveType: { select: { name: true } } },
  });
  if (!rows.length) return [];
  const corrected = await prisma.workflowInstance.findMany({ where: { organizationId, resubmissionOfSubjectId: { in: rows.map((r) => r.id) } }, select: { resubmissionOfSubjectId: true } });
  return rows.filter((r) => !corrected.some((c) => c.resubmissionOfSubjectId === r.id));
}
