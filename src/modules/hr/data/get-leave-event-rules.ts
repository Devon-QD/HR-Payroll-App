import { prisma } from "@/lib/prisma";
import { LEAVE_EVENT_KIND_SELECT, toLeaveEventKind } from "@/src/modules/hr/data/leave-event-access";
import { LEAVE_TAKEN_STATUSES } from "@/src/modules/hr/lib/leave-day-clash";
import type { LeaveEventKindInUse } from "@/src/modules/hr/lib/leave-event";

const iso = (value: Date) => value.toISOString().slice(0, 10);

export type LeaveEventVersionRecord = {
  id: string;
  version: number;
  status: "DRAFT" | "ACTIVATED" | "DISCARDED";
  effectiveFrom: string | null;
  changeNote: string | null;
  approversSeeDetails: boolean;
  activatedByName: string | null;
  kinds: LeaveEventKindInUse[];
};

/** A leave type's events, every version, newest first; and what a change would meet. */
export async function getLeaveEventRules(organizationId: string, leaveTypeId: string, today: string) {
  const type = await prisma.leaveType.findFirst({
    where: { id: leaveTypeId, organizationId },
    select: {
      id: true,
      name: true,
      requiresBalance: true,
      eventVersions: {
        orderBy: { version: "desc" },
        select: { id: true, version: true, status: true, effectiveFrom: true, changeNote: true, approversSeeDetails: true, activatedByUserId: true, kinds: { orderBy: { sortOrder: "asc" }, select: LEAVE_EVENT_KIND_SELECT } },
      },
    },
  });
  if (!type) return null;
  const userIds = [...new Set(type.eventVersions.flatMap((version) => version.activatedByUserId ?? []))];
  const used = [...new Set(type.eventVersions.flatMap((version) => version.kinds.flatMap((kind) => kind.documentKindId ?? [])))];
  const [users, openRequests, documentKinds] = await Promise.all([
    userIds.length > 0 ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
    prisma.leaveRequest.count({ where: { leaveTypeId, status: { in: [...LEAVE_TAKEN_STATUSES] }, endDate: { gte: new Date(`${today}T00:00:00.000Z`) } } }),
    prisma.leaveDocumentKind.findMany({ where: { organizationId, OR: [{ isActive: true }, { id: { in: used } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const nameOf = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));
  return {
    id: type.id,
    name: type.name,
    requiresBalance: type.requiresBalance,
    /** Requests waiting, or approved and not over: they keep what they were sent with. */
    openRequests,
    documentKinds,
    versions: type.eventVersions.map(
      ({ activatedByUserId, ...version }): LeaveEventVersionRecord => ({
        ...version,
        effectiveFrom: version.effectiveFrom ? iso(version.effectiveFrom) : null,
        activatedByName: activatedByUserId ? (nameOf.get(activatedByUserId) ?? null) : null,
        kinds: version.kinds.map(toLeaveEventKind),
      }),
    ),
  };
}
