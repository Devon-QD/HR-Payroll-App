/**
 * Each person's approval path for the Organization page. Pure: no Prisma.
 *
 * Path: their approver (the holder of the position they report to) → their
 * own backup while the approver is away → the next person up → HR. The
 * backup is stored per person (core.workflow_backup_approvers) and read by
 * the workflow engine, so leave routing uses exactly what the page shows.
 */

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

/** Organization page views. */
export type OrganizationTab = "chart" | "structure" | "assignments" | "route" | "changes" | "attention";

export function parseOrganizationTab(value: string | undefined): OrganizationTab {
  return value === "structure" || value === "assignments" || value === "route" || value === "changes" || value === "attention" ? value : "chart";
}

export type CoverPerson = {
  userId: string;
  name: string;
  employeeId: string | null;
  positionTitle: string | null;
};

export type CoverDirectory = {
  /** yyyy-mm-dd */
  today: string;
  /** Active users who can take part in leave approvals (no Board members). */
  people: CoverPerson[];
  userIdByEmployeeId: Record<string, string>;
  /** employeeId → their backup approver's user id. */
  backups: Record<string, string>;
  /** Users away today (approved leave covering today, or marked On leave). */
  awayUserIds: string[];
};

export const EMPTY_COVER_DIRECTORY: CoverDirectory = {
  today: "1970-01-01",
  people: [],
  userIdByEmployeeId: {},
  backups: {},
  awayUserIds: [],
};

type Positions = Map<string, OrganizationChartPosition>;
export type ChartHolder = OrganizationChartPosition["holders"][number];

export function personName(directory: CoverDirectory, userId: string): string {
  return directory.people.find((person) => person.userId === userId)?.name ?? "Someone no longer active";
}

export function holderName(holder: ChartHolder): string {
  return holder.preferredName ?? holder.employeeName;
}

export function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}

export function isBoardSeat(position: OrganizationChartPosition | undefined): boolean {
  return Boolean(position && (position.isChartUnit || isGovernanceChartGroup(position.chartGroup)));
}

/** The position a holder reports to: their own line, else the position's. */
export function holderReportsToId(position: OrganizationChartPosition, holder: ChartHolder): string | null {
  return holder.reportsToPositionId ?? position.reportsToPositionId;
}

export type PathPerson = {
  name: string;
  userId: string | null;
  employeeId: string;
  positionId: string;
  positionTitle: string;
};

/**
 * Walk up from `startId` to the first filled position whose holder can
 * approve (has a user, is not `skip`). Vacant seats are passed over; the
 * Board ends the walk (Board members take no part in approvals).
 */
function firstApproverFrom(
  startId: string | null,
  positions: Positions,
  directory: CoverDirectory,
  skip: Set<string>,
): PathPerson | null {
  const seen = new Set<string>();
  let id = startId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const seat = positions.get(id);
    if (!seat || isBoardSeat(seat)) return null;
    for (const holder of seat.holders) {
      const userId = directory.userIdByEmployeeId[holder.employeeId] ?? null;
      if (skip.has(holder.employeeId) || (userId && skip.has(userId))) continue;
      if (!userId) continue;
      return {
        name: holderName(holder),
        userId,
        employeeId: holder.employeeId,
        positionId: seat.id,
        positionTitle: seat.title,
      };
    }
    id = seat.reportsToPositionId;
  }
  return null;
}

/** Who approves this person's leave (their reporting line). Null = HR. */
export function approverFor(input: {
  position: OrganizationChartPosition;
  holder: ChartHolder;
  positions: Positions;
  directory: CoverDirectory;
  /** Preview a different line (the window's "Change"). */
  reportsToPositionId?: string | null;
}): PathPerson | null {
  const start =
    input.reportsToPositionId !== undefined
      ? (input.reportsToPositionId ?? input.position.reportsToPositionId)
      : holderReportsToId(input.position, input.holder);
  return firstApproverFrom(start, input.positions, input.directory, new Set([input.holder.employeeId]));
}

export type PathStep = {
  kind: "approver" | "backup" | "next" | "hr";
  name: string;
  role: string;
  away: boolean;
};

/**
 * The person's full path, as the engine runs it: approver; while they are
 * away, the backup (if set and not away too); else the next person up; HR.
 */
export function buildApprovalPath(input: {
  position: OrganizationChartPosition;
  holder: ChartHolder;
  positions: Positions;
  directory: CoverDirectory;
  reportsToPositionId?: string | null;
  /** Preview a different backup ("" or null = none). */
  backupUserId?: string | null;
}): PathStep[] {
  const { directory } = input;
  const away = new Set(directory.awayUserIds);
  const approver = approverFor(input);
  if (!approver) {
    return [{ kind: "hr", name: "HR", role: "Approves (nobody above to approve)", away: false }];
  }
  const approverFirst = firstName(approver.name);
  const steps: PathStep[] = [
    { kind: "approver", name: approver.name, role: `Approves · ${approver.positionTitle}`, away: away.has(approver.userId!) },
  ];
  const backupUserId =
    input.backupUserId !== undefined ? input.backupUserId || null : (directory.backups[input.holder.employeeId] ?? null);
  if (backupUserId) {
    steps.push({ kind: "backup", name: personName(directory, backupUserId), role: `If ${approverFirst} is away`, away: away.has(backupUserId) });
  }
  const skip = new Set<string>([input.holder.employeeId, approver.userId!, ...(backupUserId ? [backupUserId] : [])]);
  const next = firstApproverFrom(
    input.positions.get(approver.positionId)?.reportsToPositionId ?? null,
    input.positions,
    directory,
    skip,
  );
  if (next) {
    steps.push({
      kind: "next",
      name: next.name,
      role: backupUserId ? `If both are away · ${next.positionTitle}` : `If ${approverFirst} is away · ${next.positionTitle}`,
      away: away.has(next.userId!),
    });
  }
  steps.push({ kind: "hr", name: "HR", role: "Verifies", away: false });
  return steps;
}

export type PersonEntry = {
  position: OrganizationChartPosition;
  holder: ChartHolder;
  approver: PathPerson | null;
};

/** Every staff member in a position, with their approver. */
export function staffEntries(positions: Positions, directory: CoverDirectory): PersonEntry[] {
  const result: PersonEntry[] = [];
  for (const position of positions.values()) {
    if (!position.isActive || isBoardSeat(position)) continue;
    for (const holder of position.holders) {
      result.push({ position, holder, approver: approverFor({ position, holder, positions, directory }) });
    }
  }
  return result;
}

/** People who have an approver but no backup for when they are away. */
export function peopleWithoutBackup(positions: Positions, directory: CoverDirectory): PersonEntry[] {
  return staffEntries(positions, directory)
    .filter((entry) => entry.approver && !directory.backups[entry.holder.employeeId])
    .sort((a, b) => holderName(a.holder).localeCompare(holderName(b.holder)));
}

/** People who can be chosen as a backup: anyone but those listed. */
export function coverCandidates(directory: CoverDirectory, excludeUserIds: (string | null | undefined)[]): CoverPerson[] {
  const skip = new Set(excludeUserIds.filter(Boolean));
  return directory.people.filter((person) => !skip.has(person.userId)).sort((a, b) => a.name.localeCompare(b.name));
}
