import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { lineAtEndOf, plannedBy, withLines, type Line } from "@/src/modules/governance/lib/change-set";
import type { LineDates } from "@/src/modules/governance/lib/assignments";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";

type Db = Prisma.TransactionClient | typeof prisma;
export const LINE_HISTORY_MIGRATION = "20270405090000_reporting_history_and_changes";

/** Agreed changes still to come. One that is stuck is left out until it is sorted out. */
export async function scheduledChanges(organizationId: string, db: Db = prisma, exceptId?: string) {
  const rows = await db.orgChangeSet.findMany({
    where: { organizationId, status: "SCHEDULED", problem: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: [{ effectiveOn: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, effectiveOn: true, items: { select: { positionId: true, toPositionId: true } } },
  });
  return rows.map((r) => ({ id: r.id, title: r.title, effectiveOn: r.effectiveOn.toISOString().slice(0, 10), lines: r.items.map((i): Line => ({ positionId: i.positionId, reportsToPositionId: i.toPositionId })) }));
}

/**
 * The structure with the reporting lines of another day: as recorded for a day
 * gone by, as agreed for a day to come. Today's are left as they are, and live
 * requests never come through here.
 */
export async function withLinesOn(org: OrgSnapshot, day: string, today = todayIsoDate()): Promise<OrgSnapshot> {
  if (day === today) return org;
  if (day > today) return plannedBy(org, await scheduledChanges(org.organizationId), day);
  const rows = await prisma.reportingLineHistory.findMany({
    where: {
      replacedAt: { gte: new Date(`${day}T00:00:00.000Z`) },
      OR: [{ position: { department: { organizationId: org.organizationId } } }, { assignment: { isCurrent: true, employee: { organizationId: org.organizationId } } }],
    },
    orderBy: { replacedAt: "asc" },
    select: { positionId: true, reportsToPositionId: true, replacedAt: true, assignment: { select: { employeeId: true } } },
  });
  const bySubject = new Map<string, { on: string; at: number; reportsToPositionId: string | null }[]>();
  for (const r of rows) {
    const key = r.positionId ?? r.assignment!.employeeId;
    bySubject.set(key, [...(bySubject.get(key) ?? []), { on: isoDateInTimeZone(r.replacedAt), at: r.replacedAt.getTime(), reportsToPositionId: r.reportsToPositionId }]);
  }
  const lines: Line[] = [];
  const employees = new Map(org.employees);
  for (const [id, replaced] of bySubject) {
    const was = lineAtEndOf(day, replaced);
    if (was === undefined) continue;
    // A position deleted since can't be drawn, so its reports stand alone.
    const line = was && org.positions.has(was) ? was : null;
    if (org.positions.has(id)) lines.push({ positionId: id, reportsToPositionId: line });
    const person = employees.get(id);
    if (person) employees.set(id, { ...person, reportsToPositionId: line });
  }
  return withLines({ ...org, employees }, lines);
}

/** The first day reporting history was kept here. Null when it can't be told. */
export async function lineHistorySince(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ finished_at: Date | null }[]>`SELECT finished_at FROM "_prisma_migrations" WHERE migration_name = ${LINE_HISTORY_MIGRATION} AND rolled_back_at IS NULL`;
    return rows[0]?.finished_at ? isoDateInTimeZone(rows[0].finished_at) : null;
  } catch {
    return null;
  }
}

/** When each line in force began. Only what was recorded: the rest began before `recordedFrom`. */
export async function currentLineDates(organizationId: string): Promise<LineDates> {
  const from = await lineHistorySince();
  const start = from ? new Date(`${from}T00:00:00.000Z`) : null;
  const [positions, people, newPositions, newSeats] = await Promise.all([
    prisma.reportingLineHistory.groupBy({ by: ["positionId"], where: { position: { department: { organizationId } } }, _max: { replacedAt: true } }),
    prisma.reportingLineHistory.findMany({ where: { assignment: { isCurrent: true, employee: { organizationId } } }, orderBy: { replacedAt: "asc" }, select: { replacedAt: true, assignment: { select: { employeeId: true } } } }),
    // Added since history began, so its line is as old as it is unless replaced.
    start ? prisma.position.findMany({ where: { department: { organizationId }, createdAt: { gte: start } }, select: { id: true, createdAt: true } }) : [],
    start ? prisma.employeeAssignment.findMany({ where: { isCurrent: true, employee: { organizationId }, createdAt: { gte: start } }, select: { employeeId: true, startDate: true } }) : [],
  ]);
  return {
    recordedFrom: from,
    positions: Object.fromEntries([...newPositions.map((p) => [p.id, isoDateInTimeZone(p.createdAt)]), ...positions.map((p) => [p.positionId!, isoDateInTimeZone(p._max.replacedAt!)])]),
    people: Object.fromEntries([...newSeats.map((a) => [a.employeeId, a.startDate.toISOString().slice(0, 10)]), ...people.map((p) => [p.assignment!.employeeId, isoDateInTimeZone(p.replacedAt)])]),
  };
}
