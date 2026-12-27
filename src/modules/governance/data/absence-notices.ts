/** Absence notices the viewer may see, and who they may report for. */
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getGovernedRequest, listGovernedTasks, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { ABSENCE_NOTICE, NOTICE_LABEL, type NoticeKind } from "@/src/modules/governance/services/absence-notice-subject";
import { getLeaveOverlap } from "@/src/modules/hr/data/get-leave-calendar";
import type { LeaveOverlap } from "@/src/modules/hr/lib/leave-overlap";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { isLeaveOnBehalfTargetAllowed } from "@/src/modules/hr/lib/leave-request-mode";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type NoticeRow = { id: string; employeeId: string; employeeName: string; reason: string; status: string; from: string; to: string | null; note: string | null; reportedAt: string };

const WHO = { select: { firstName: true, lastName: true } } as const;
const row = (n: { id: string; employeeId: string; kind: string; status: string; startDate: Date; lastDate: Date | null; note: string | null; createdAt: Date; employee: { firstName: string; lastName: string } }): NoticeRow => ({
  id: n.id, employeeId: n.employeeId, employeeName: `${n.employee.firstName} ${n.employee.lastName}`, reason: NOTICE_LABEL[n.kind as NoticeKind] ?? n.kind, status: n.status,
  from: n.startDate.toISOString().slice(0, 10), to: n.lastDate?.toISOString().slice(0, 10) ?? null, note: n.note, reportedAt: n.createdAt.toISOString(),
});

export async function myNotices(organizationId: string, employeeId: string): Promise<NoticeRow[]> {
  return (await prisma.absenceNotice.findMany({ where: { organizationId, employeeId }, orderBy: { startDate: "desc" }, take: 5, include: { employee: WHO } })).map(row);
}

/** Notices waiting on the viewer, oldest first. */
export async function noticesWaitingOn(viewer: { userId: string; organizationId: string; permissions: readonly string[] }): Promise<NoticeRow[]> {
  const ids = (await listGovernedTasks(viewer, "mine")).filter((t) => t.subjectType === ABSENCE_NOTICE).map((t) => t.subjectId);
  return ids.length ? (await prisma.absenceNotice.findMany({ where: { id: { in: ids }, organizationId: viewer.organizationId, status: "PENDING" }, orderBy: { createdAt: "asc" }, include: { employee: WHO } })).map(row) : [];
}

/** The ones the viewer holds now, signed, or sent. Leave managers see them all. */
async function visibleIds(viewer: UserCapabilities, organizationId: string): Promise<string[] | null> {
  if (viewer.can("leave.manage")) return null;
  const [open, signed] = await Promise.all([
    listGovernedTasks({ userId: viewer.userId, organizationId, permissions: viewer.permissions }, "mine"),
    prisma.workflowDecision.findMany({ where: { actorUserId: viewer.userId, instance: { organizationId, subjectType: ABSENCE_NOTICE } }, select: { instance: { select: { subjectId: true } } } }),
  ]);
  return [...open.filter((t) => t.subjectType === ABSENCE_NOTICE).map((t) => t.subjectId), ...signed.map((d) => d.instance.subjectId)];
}

export async function listNotices(viewer: UserCapabilities, organizationId: string): Promise<NoticeRow[]> {
  const ids = await visibleIds(viewer, organizationId);
  return (await prisma.absenceNotice.findMany({ where: { organizationId, ...(ids ? { OR: [{ id: { in: ids } }, { reportedByUserId: viewer.userId }] } : {}) }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], take: 200, include: { employee: WHO } })).map(row);
}

export type NoticeView = NoticeRow & { reportedBy: string | null; own: boolean; mayWithdraw: boolean; workflow: GovernedRequest | null; people: { id: string; name: string }[]; applyHref: string | null; /** Who else is away, for the officers told about it. */ overlap: LeaveOverlap | null };

export async function getNotice(viewer: UserCapabilities, organizationId: string, id: string): Promise<NoticeView | null> {
  const n = await prisma.absenceNotice.findFirst({ where: { id, organizationId }, include: { employee: WHO } });
  if (!n) return null;
  const own = viewer.employeeId === n.employeeId, sent = n.reportedByUserId === viewer.userId, manages = viewer.can("leave.manage");
  if (!own && !sent && !manages && !(await visibleIds(viewer, organizationId))?.includes(id)) return null;
  const until = n.lastDate ?? n.startDate;
  const [workflow, reporter, leave, scope] = await Promise.all([
    getGovernedRequest({ userId: viewer.userId, organizationId, permissions: viewer.permissions }, ABSENCE_NOTICE, id, manages && !own),
    prisma.user.findUnique({ where: { id: n.reportedByUserId }, select: { firstName: true, lastName: true } }),
    prisma.leaveRequest.count({ where: { employeeId: n.employeeId, status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] }, startDate: { lte: until }, endDate: { gte: n.startDate } } }),
    getLeaveOnBehalfScope(viewer),
  ]);
  const people = workflow?.canReassign ? await prisma.user.findMany({ where: { organizationId, isActive: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }) : [];
  const shown = row(n);
  const overlap = !own && n.status === "PENDING" && (manages || workflow?.act) ? await getLeaveOverlap({ organizationId, employeeId: n.employeeId, from: shown.from, to: shown.to ?? shown.from }) : null;
  const dates = `from=${shown.from}${shown.to ? `&to=${shown.to}` : ""}`;
  const needsLeave = leave === 0 && (n.status === "PENDING" || n.status === "RECEIVED");
  return {
    ...shown, own, overlap, reportedBy: reporter ? `${reporter.firstName} ${reporter.lastName}` : null, mayWithdraw: n.status === "PENDING" && (own || sent || manages), workflow, people: people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` })),
    applyHref: !needsLeave ? null : own ? (viewer.can("leave.request") ? `/me/leave/new?${dates}` : null) : isLeaveOnBehalfTargetAllowed(scope, n.employeeId) ? `/people/leave/new?employeeId=${n.employeeId}&${dates}` : null,
  };
}

/** Whose absence the viewer may report: their own team, or anyone for HR. Never themselves here. */
export async function reportablePeople(viewer: UserCapabilities, organizationId: string): Promise<{ id: string; name: string }[]> {
  const scope = await getLeaveOnBehalfScope(viewer);
  if (scope.kind === "none") return [];
  const people = await prisma.employee.findMany({ where: { organizationId, deletedAt: null, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, ...staffOnlyEmployeeWhere() }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } });
  return people.filter((p) => p.id !== viewer.employeeId && isLeaveOnBehalfTargetAllowed(scope, p.id)).map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` }));
}
