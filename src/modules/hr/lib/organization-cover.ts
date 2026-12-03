/**
 * Manager cover ("next in line") for the Organization page. Pure: no Prisma.
 *
 * Cover is stored as the workflow engine's standing ALTERNATE (from the
 * manager's user to the cover's user), and planned hand-overs as dated
 * DELEGATIONs, so leave routing uses exactly what the page shows.
 */

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

/** Organization page views. */
export type OrganizationTab = "chart" | "structure" | "attention";

export function parseOrganizationTab(value: string | undefined): OrganizationTab {
  return value === "structure" || value === "attention" ? value : "chart";
}

export type CoverPerson = {
  userId: string;
  name: string;
  employeeId: string | null;
  positionTitle: string | null;
};

export type CoverAlternate = {
  id: string;
  fromUserId: string;
  toUserId: string;
};

export type CoverHandover = {
  id: string;
  fromUserId: string;
  toUserId: string;
  /** yyyy-mm-dd */
  startsOn: string;
  /** yyyy-mm-dd */
  endsOn: string | null;
};

export type CoverDirectory = {
  /** yyyy-mm-dd */
  today: string;
  /** Active users who can take part in leave approvals (no Board members). */
  people: CoverPerson[];
  userIdByEmployeeId: Record<string, string>;
  alternates: CoverAlternate[];
  /** Current and future hand-overs (ended ones are left out). */
  handovers: CoverHandover[];
  /** Users away today (approved leave covering today, or marked On leave). */
  awayUserIds: string[];
};

export const EMPTY_COVER_DIRECTORY: CoverDirectory = {
  today: "1970-01-01",
  people: [],
  userIdByEmployeeId: {},
  alternates: [],
  handovers: [],
  awayUserIds: [],
};

type ChartHolder = OrganizationChartPosition["holders"][number];

export function coverFor(directory: CoverDirectory, fromUserId: string): CoverAlternate | null {
  return directory.alternates.find((row) => row.fromUserId === fromUserId) ?? null;
}

export function handoversFor(directory: CoverDirectory, fromUserId: string): CoverHandover[] {
  return directory.handovers
    .filter((row) => row.fromUserId === fromUserId)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
}

/** The hand-over in force today, if any. */
export function activeHandover(directory: CoverDirectory, fromUserId: string): CoverHandover | null {
  return (
    handoversFor(directory, fromUserId).find(
      (row) => row.startsOn <= directory.today && (!row.endsOn || row.endsOn >= directory.today),
    ) ?? null
  );
}

export function personName(directory: CoverDirectory, userId: string): string {
  return directory.people.find((person) => person.userId === userId)?.name ?? "Someone no longer active";
}

function isOperational(position: OrganizationChartPosition | undefined): position is OrganizationChartPosition {
  return Boolean(position && position.isActive && !position.isChartUnit && !isGovernanceChartGroup(position.chartGroup));
}

/** The position a holder reports to: their own line, else the position's. */
export function holderReportsToId(position: OrganizationChartPosition, holder: ChartHolder): string | null {
  return holder.reportsToPositionId ?? position.reportsToPositionId;
}

/**
 * Positions that someone reports to (a position below it, or a person whose
 * own line points here). Their holders are the ones who need cover.
 */
export function managerPositionIds(positions: Map<string, OrganizationChartPosition>): Set<string> {
  const ids = new Set<string>();
  for (const position of positions.values()) {
    if (!isOperational(position)) continue;
    if (position.holders.length === 0) {
      if (position.reportsToPositionId) ids.add(position.reportsToPositionId);
      continue;
    }
    for (const holder of position.holders) {
      const target = holderReportsToId(position, holder);
      if (target) ids.add(target);
    }
  }
  return new Set([...ids].filter((id) => isOperational(positions.get(id))));
}

export type CoverRouteStep = {
  name: string;
  /** "Usual approver", "If they're away", … */
  role: string;
  away: boolean;
};

/** First filled, non-Board position above `positionId`, with its holder's user. */
function nextUpWithUser(
  positionId: string,
  positions: Map<string, OrganizationChartPosition>,
  directory: CoverDirectory,
  skipUserIds: Set<string>,
): { name: string; userId: string; positionTitle: string } | null {
  const seen = new Set<string>([positionId]);
  let nextId = positions.get(positionId)?.reportsToPositionId ?? null;
  while (nextId && !seen.has(nextId)) {
    seen.add(nextId);
    const seat = positions.get(nextId);
    if (!seat) return null;
    if (isOperational(seat)) {
      for (const holder of seat.holders) {
        const userId = directory.userIdByEmployeeId[holder.employeeId];
        if (userId && !skipUserIds.has(userId)) {
          return { name: holder.preferredName ?? holder.employeeName, userId, positionTitle: seat.title };
        }
      }
    }
    nextId = seat.reportsToPositionId;
  }
  return null;
}

/**
 * Who approves leave for the people under one manager, in order: the
 * manager, their hand-over (if one is in force today) or cover, the next
 * person up, then HR. Mirrors the engine: cover is used only while the
 * manager is away; if the cover is away too it goes up the line.
 */
export function buildCoverRoute(input: {
  positionId: string;
  holder: ChartHolder;
  positions: Map<string, OrganizationChartPosition>;
  directory: CoverDirectory;
}): CoverRouteStep[] {
  const { directory } = input;
  const away = new Set(directory.awayUserIds);
  const managerUserId = directory.userIdByEmployeeId[input.holder.employeeId] ?? null;
  const managerName = input.holder.preferredName ?? input.holder.employeeName;
  const steps: CoverRouteStep[] = [
    { name: managerName, role: "Usual approver", away: managerUserId ? away.has(managerUserId) : false },
  ];
  const skip = new Set<string>(managerUserId ? [managerUserId] : []);
  const firstName = managerName.split(" ")[0] ?? managerName;

  // A hand-over in force sends everything to that person for its dates.
  const handover = managerUserId ? activeHandover(directory, managerUserId) : null;
  if (handover) {
    steps[0]!.role = "Usual approver · handed over";
    steps.push({
      name: personName(directory, handover.toUserId),
      role: handover.endsOn ? `Approving until ${handover.endsOn}` : "Approving for now",
      away: away.has(handover.toUserId),
    });
    steps.push({ name: "HR", role: "If nobody can approve", away: false });
    return steps;
  }

  const cover = managerUserId ? coverFor(directory, managerUserId) : null;
  if (cover) {
    steps.push({ name: personName(directory, cover.toUserId), role: `If ${firstName} is away`, away: away.has(cover.toUserId) });
    skip.add(cover.toUserId);
  }

  const above = nextUpWithUser(input.positionId, input.positions, directory, skip);
  if (above) {
    steps.push({
      name: above.name,
      role: cover ? `If both are away · ${above.positionTitle}` : `If ${firstName} is away · ${above.positionTitle}`,
      away: away.has(above.userId),
    });
  }
  steps.push({ name: "HR", role: "If nobody above is available", away: false });
  return steps;
}

export type ManagerWithoutCover = {
  positionId: string;
  positionTitle: string;
  departmentName: string;
  employeeName: string;
  assignmentId: string;
};

/** Holders of manager positions (with a user account) who have no cover set. */
export function managersWithoutCover(
  positions: Map<string, OrganizationChartPosition>,
  directory: CoverDirectory,
): ManagerWithoutCover[] {
  const result: ManagerWithoutCover[] = [];
  for (const id of managerPositionIds(positions)) {
    const position = positions.get(id)!;
    for (const holder of position.holders) {
      const userId = directory.userIdByEmployeeId[holder.employeeId];
      if (!userId || coverFor(directory, userId)) continue;
      result.push({
        positionId: position.id,
        positionTitle: position.title,
        departmentName: position.departmentName,
        employeeName: holder.preferredName ?? holder.employeeName,
        assignmentId: holder.assignmentId,
      });
    }
  }
  return result.sort((a, b) => a.positionTitle.localeCompare(b.positionTitle));
}

/** People who may cover for `fromUserId`: anyone else in the directory. */
export function coverCandidates(directory: CoverDirectory, fromUserId: string): CoverPerson[] {
  return directory.people
    .filter((person) => person.userId !== fromUserId)
    .sort((a, b) => a.name.localeCompare(b.name));
}
