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

export type ApprovalsWaiting = { waiting: number; delegated: number; groups: ApprovalGroup[] };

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
  return {
    waiting: approvals.length,
    delegated: approvals.filter((item) => item.ref.delegated === "1").length,
    groups,
  };
}
