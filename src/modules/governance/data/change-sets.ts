/** Planned reporting changes, ready to show. */
import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { cannotDecideChange, changeStatusText, OPEN_CHANGE_STATUSES, seatName, type ChangeStatus } from "@/src/modules/governance/lib/change-set";
import { changeDeciders, plannedLinesOf, seatsOfUser, type SavedImpact } from "@/src/modules/governance/services/change-sets";

export type ChangeSetView = {
  id: string; title: string; reason: string | null; effectiveOn: string; status: ChangeStatus; statusText: string; problem: string | null; seen: string;
  lines: { positionId: string; from: string | null; to: string | null; position: string; before: string; after: string }[];
  impact: SavedImpact | null; decisionNote: string | null; cancelReason: string | null;
  did: DidStep[]; waiting: string[];
  mine: boolean; cannotDecide: string | null; /** Nobody else can approve it. */ alone: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Open ones first, then the latest closed ones. Drafts are shown to everyone who may change the structure. */
export async function listChangeSets(organizationId: string, viewer: { userId: string }): Promise<ChangeSetView[]> {
  const [open, closed, positions, mySeats] = await Promise.all([
    prisma.orgChangeSet.findMany({ where: { organizationId, status: { in: [...OPEN_CHANGE_STATUSES] } }, orderBy: [{ effectiveOn: "asc" }, { createdAt: "asc" }], include: { items: true } }),
    // A discarded draft never went to anyone, so it is not history.
    prisma.orgChangeSet.findMany({ where: { organizationId, OR: [{ status: { in: ["APPLIED", "DECLINED"] } }, { status: "CANCELLED", submittedAt: { not: null } }] }, orderBy: { updatedAt: "desc" }, take: 50, include: { items: true } }),
    prisma.position.findMany({ where: { department: { organizationId } }, select: { id: true, title: true, code: true } }),
    seatsOfUser(viewer.userId),
  ]);
  const rows = [...open, ...closed];
  if (!rows.length) return [];
  const names = await userNames(rows.flatMap((r) => [r.createdByUserId, r.decidedByUserId, r.cancelledByUserId]));
  const seats = new Map(positions.map((p) => [p.id, p]));
  const today = todayIsoDate();
  return Promise.all(rows.map(async (r): Promise<ChangeSetView> => {
    const about = { createdByUserId: r.createdByUserId, positionIds: r.items.map((i) => i.positionId) };
    const others = r.status === "SUBMITTED" ? await changeDeciders(organizationId, about) : [];
    const impact = r.impact as unknown as SavedImpact | null;
    const name = (id: string | null) => (id ? seatName(seats.get(id)) : "Nobody");
    const effectiveOn = iso(r.effectiveOn);
    return {
      id: r.id, title: r.title, reason: r.reason, effectiveOn, status: r.status as ChangeStatus, statusText: changeStatusText({ status: r.status, problem: r.problem, effectiveOn }, today), problem: r.problem, seen: r.updatedAt.toISOString(),
      lines: plannedLinesOf(r).map((l) => ({ positionId: l.positionId, from: l.from, to: l.reportsToPositionId, position: name(l.positionId), before: name(l.from), after: name(l.reportsToPositionId) })).sort((a, b) => a.position.localeCompare(b.position)),
      impact, decisionNote: r.decisionNote, cancelReason: r.cancelReason,
      did: didSteps(names, [
        { action: "Prepared", userId: r.createdByUserId, at: r.createdAt },
        { action: r.status === "DECLINED" ? "Declined" : "Approved", userId: r.decidedByUserId, at: r.decidedAt },
        { action: "Took effect", userId: null, at: r.appliedAt },
        { action: "Cancelled", userId: r.cancelledByUserId, at: r.cancelledAt },
      ]),
      waiting: r.status === "SUBMITTED" ? ["Not approved yet"] : r.status === "SCHEDULED" ? ["Not in effect yet"] : [],
      mine: r.createdByUserId === viewer.userId,
      cannotDecide: r.status === "SUBMITTED" ? cannotDecideChange({ userId: viewer.userId, positionIds: mySeats }, about, others.length > 0) : null,
      alone: r.status === "SUBMITTED" && others.length === 0,
    };
  }));
}

/** For Needs you: ones to approve, and ones that could not take effect. */
export async function listWaitingChangeSets(organizationId: string, viewer: { userId: string }) {
  const rows = await prisma.orgChangeSet.findMany({ where: { organizationId, OR: [{ status: "SUBMITTED" }, { status: "SCHEDULED", problem: { not: null } }] }, orderBy: { effectiveOn: "asc" }, take: 100, include: { items: { select: { positionId: true } } } });
  if (!rows.length) return [];
  const mySeats = await seatsOfUser(viewer.userId);
  return Promise.all(rows.map(async (r) => {
    const about = { createdByUserId: r.createdByUserId, positionIds: r.items.map((i) => i.positionId) };
    const barred = r.status === "SUBMITTED" && cannotDecideChange({ userId: viewer.userId, positionIds: mySeats }, about, (await changeDeciders(organizationId, about)).length > 0);
    return { id: r.id, title: r.title, count: r.items.length, on: iso(r.effectiveOn), at: r.submittedAt ?? r.createdAt, stopped: r.status === "SCHEDULED", waitingOnOthers: Boolean(barred) };
  }));
}

export type LineHistoryRow = { who: string | null; reportedTo: string; from: string | null; until: string; changeSet: { id: string; title: string } | null };

/** Earlier lines of one position, and of the people in it who have their own. Newest first. */
export async function listLineHistory(organizationId: string, positionId: string): Promise<LineHistoryRow[]> {
  const rows = await prisma.reportingLineHistory.findMany({
    where: { OR: [{ positionId, position: { department: { organizationId } } }, { assignment: { positionId, isCurrent: true, employee: { organizationId } } }] },
    orderBy: { replacedAt: "asc" },
    include: { changeSet: { select: { id: true, title: true } }, assignment: { select: { employee: { select: { firstName: true, lastName: true, preferredName: true } } } } },
  });
  if (!rows.length) return [];
  const seats = new Map((await prisma.position.findMany({ where: { id: { in: rows.flatMap((r) => r.reportsToPositionId ?? []) } }, select: { id: true, title: true, code: true } })).map((p) => [p.id, p]));
  // Each line began when the one before it ended. The first one's start was not recorded.
  const began = new Map<string, string>();
  return rows.map((r) => {
    const key = r.positionId ?? r.assignmentId!, until = isoDateInTimeZone(r.replacedAt), from = began.get(key) ?? null;
    began.set(key, until);
    const e = r.assignment?.employee;
    return { who: e ? `${e.preferredName?.trim() || e.firstName} ${e.lastName}` : null, reportedTo: r.reportsToPositionId ? seatName(seats.get(r.reportsToPositionId)) : e ? "The position's own line" : "Nobody", from, until, changeSet: r.changeSet };
  }).reverse();
}
