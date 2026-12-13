/**
 * Rules for the two manager cards on Home: who is available, and whose
 * approvals nobody has been chosen to cover. Pure: no Prisma, client-safe.
 * All dates are yyyy-mm-dd.
 */
import type { InboxItem, InboxItemType } from "@/src/modules/communication/inbox/lib/inbox-types";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";

export type TeamLeave = { employeeId: string; startDate: string; endDate: string };

export type AwayPerson = { employeeId: string; name: string; startDate: string; endDate: string };

export type TeamAvailability = {
  total: number;
  available: number;
  onLeave: number;
  /** Marked "On leave" on their record, with no approved request for today. */
  otherAbsence: number;
  /** Out today; or, when everyone is in, who goes next. */
  people: AwayPerson[];
  peopleAre: "out" | "next";
};

export function teamAvailability(input: {
  today: string;
  /** How far ahead to look for the next people away. */
  until: string;
  members: readonly { id: string; name: string; markedOnLeave: boolean }[];
  /** Approved leave only. */
  leave: readonly TeamLeave[];
}): TeamAvailability {
  const { today, until, members } = input;
  const nameOf = new Map(members.map((member) => [member.id, member.name]));
  const leave = input.leave
    .filter((row) => nameOf.has(row.employeeId) && row.endDate >= today && row.startDate <= until)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));

  const onePerPerson = (rows: readonly TeamLeave[]): AwayPerson[] => {
    const seen = new Map<string, AwayPerson>();
    for (const row of rows) {
      if (seen.has(row.employeeId)) continue;
      seen.set(row.employeeId, {
        employeeId: row.employeeId,
        name: nameOf.get(row.employeeId)!,
        startDate: row.startDate,
        endDate: row.endDate,
      });
    }
    return [...seen.values()];
  };

  const out = onePerPerson(leave.filter((row) => row.startDate <= today));
  const outIds = new Set(out.map((person) => person.employeeId));
  const otherAbsence = members.filter((member) => member.markedOnLeave && !outIds.has(member.id)).length;
  return {
    total: members.length,
    available: members.length - out.length - otherAbsence,
    onLeave: out.length,
    otherAbsence,
    people: out.length > 0 ? out : onePerPerson(leave.filter((row) => row.startDate > today)),
    peopleAre: out.length > 0 ? "out" : "next",
  };
}

export type ReportingLine = {
  id: string;
  /** Whoever was picked as their manager, if anyone. */
  managerId: string | null;
  positionId: string | null;
  managerPositionId: string | null;
};

export type ReportingNode = { id: string; children: ReportingNode[] };

/**
 * Everyone below the viewer, at every level, each under the person they report
 * to. When a manager's position is empty (or its holder is not working), their
 * people move up to the next position that is filled. `lines` is every working
 * employee, in the order to show them.
 */
export function peopleBelow(
  viewerId: string,
  lines: readonly ReportingLine[],
  /** positionId → the position it reports to. */
  parentPositions: ReadonlyMap<string, string | null>,
): ReportingNode[] {
  const working = new Set([viewerId, ...lines.map((line) => line.id)]);
  const holderOf = new Map<string, string>();
  for (const line of lines) {
    if (line.positionId && !holderOf.has(line.positionId)) holderOf.set(line.positionId, line.id);
  }
  const managerOf = (line: ReportingLine): string | null => {
    if (line.managerId && line.managerId !== line.id && working.has(line.managerId)) return line.managerId;
    const tried = new Set<string>();
    let position = line.managerPositionId;
    while (position && !tried.has(position)) {
      tried.add(position);
      const holder = holderOf.get(position);
      if (holder && holder !== line.id) return holder;
      position = parentPositions.get(position) ?? null;
    }
    return null;
  };

  const reports = new Map<string, string[]>();
  for (const line of lines) {
    const manager = managerOf(line);
    if (manager) reports.set(manager, [...(reports.get(manager) ?? []), line.id]);
  }
  // Each person once, so a loop in the reporting lines cannot go round.
  const seen = new Set([viewerId]);
  const under = (id: string): ReportingNode[] => {
    const fresh = (reports.get(id) ?? []).filter((report) => !seen.has(report));
    fresh.forEach((report) => seen.add(report));
    return fresh.map((report) => ({ id: report, children: under(report) }));
  };
  return under(viewerId);
}

/** The tree as one list, managers before their people. */
export function flattenPeople(nodes: readonly ReportingNode[]): string[] {
  return nodes.flatMap((node) => [node.id, ...flattenPeople(node.children)]);
}

export type Approver = { employeeId: string; userId: string; name: string; reportIds: readonly string[] };

export type Delegation = { fromUserId: string; toUserId: string; startsOn: string; endsOn: string | null };

/** Someone who approves for others is away, and nobody was chosen to stand in. */
export type CoverageGap = AwayPerson & { people: number };

/**
 * Cover is either someone standing in for the approver (a delegation or an
 * alternate) or each of their people having a backup approver. Whoever it is
 * must be at work that day. Without it, approvals move up to the next person.
 */
export function coverageGaps(input: {
  today: string;
  until: string;
  approvers: readonly Approver[];
  /** Approved leave of everyone in the organisation, so a stand-in's own leave counts. */
  leave: readonly TeamLeave[];
  employeeIdByUserId: ReadonlyMap<string, string | null>;
  delegations: readonly Delegation[];
  /** employeeId → their backup approver's user id. */
  backups: ReadonlyMap<string, string>;
}): CoverageGap[] {
  const { today, until } = input;
  const canStandIn = (userId: string, approver: Approver, day: string) => {
    if (userId === approver.userId || !input.employeeIdByUserId.has(userId)) return false;
    const employeeId = input.employeeIdByUserId.get(userId);
    return !input.leave.some(
      (row) => row.employeeId === employeeId && row.startDate <= day && row.endDate >= day,
    );
  };
  const uncovered = (approver: Approver, day: string): number => {
    const standIn = input.delegations.some(
      (d) =>
        d.fromUserId === approver.userId &&
        d.startsOn <= day &&
        (d.endsOn === null || d.endsOn >= day) &&
        canStandIn(d.toUserId, approver, day),
    );
    if (standIn) return 0;
    return approver.reportIds.filter((id) => {
      const backup = input.backups.get(id);
      return !backup || !canStandIn(backup, approver, day);
    }).length;
  };

  const gaps: CoverageGap[] = [];
  for (const approver of input.approvers) {
    if (approver.reportIds.length === 0) continue;
    for (const row of input.leave) {
      if (row.employeeId !== approver.employeeId || row.endDate < today || row.startDate > until) continue;
      const last = row.endDate < until ? row.endDate : until;
      let people = 0;
      for (let day = row.startDate > today ? row.startDate : today; day <= last; day = addIsoDays(day, 1)) {
        people = Math.max(people, uncovered(approver, day));
      }
      if (people > 0) {
        gaps.push({
          employeeId: approver.employeeId,
          name: approver.name,
          startDate: row.startDate,
          endDate: row.endDate,
          people,
        });
      }
    }
  }
  return gaps.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
}

/** The kinds of inbox item that ask for a decision, as "2 expense claims". */
const APPROVAL_KINDS: Partial<Record<InboxItemType, [one: string, many: string]>> = {
  leave: ["leave request", "leave requests"],
  expense: ["expense claim", "expense claims"],
  payrun: ["pay run", "pay runs"],
  ach: ["payment batch", "payment batches"],
  requisition: ["requisition", "requisitions"],
  appraisal: ["appraisal", "appraisals"],
};

export type ApprovalGroup = { type: InboxItemType; count: number; label: string; overdue: number; href: string };

export type ApprovalsWaiting = {
  waiting: number;
  delegated: number;
  /** Where the delegated ones are decided. */
  delegatedHref: string;
  groups: ApprovalGroup[];
};

export function approvalsWaiting(items: readonly InboxItem[]): ApprovalsWaiting {
  const approvals = items.filter(
    (item) => item.tab === "todo" && APPROVAL_KINDS[item.type] && item.ref.own !== "1",
  );
  const groups = (Object.keys(APPROVAL_KINDS) as InboxItemType[]).flatMap((type): ApprovalGroup[] => {
    const rows = approvals.filter((item) => item.type === type);
    if (rows.length === 0) return [];
    const [one, many] = APPROVAL_KINDS[type]!;
    return [
      {
        type,
        count: rows.length,
        label: `${rows.length} ${rows.length === 1 ? one : many}`,
        overdue: rows.filter((item) => item.badge?.label === "Overdue").length,
        href: rows.length === 1 ? rows[0]!.href : type === "leave" ? "/people/leave/approvals" : "/notifications",
      },
    ];
  });
  const delegated = approvals.filter((item) => item.ref.delegated === "1");
  return {
    waiting: approvals.length,
    delegated: delegated.length,
    // Only leave is decided on someone else's behalf.
    delegatedHref: delegated.length === 1 ? delegated[0]!.href : "/people/leave/approvals",
    groups,
  };
}
