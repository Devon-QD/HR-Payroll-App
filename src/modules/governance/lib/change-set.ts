/** Planned changes to reporting lines: the rules. Pure and client-safe. */
import type { OrgSnapshot, SnapshotPosition } from "@/src/modules/governance/lib/model";
import { wouldCreateReportingLoop } from "@/src/modules/governance/lib/rules";

export const CHANGE_STATUSES = ["DRAFT", "SUBMITTED", "SCHEDULED", "APPLIED", "DECLINED", "CANCELLED"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export const OPEN_CHANGE_STATUSES: readonly ChangeStatus[] = ["DRAFT", "SUBMITTED", "SCHEDULED"];

export type Line = { positionId: string; reportsToPositionId: string | null };
/** `from` is the line it was prepared against. */
export type PlannedLine = Line & { from: string | null };
export type LineProblem = { positionId: string; text: string };

export const changeSetHref = (id: string) => `/people/structure?tab=changes&change=${id}`;

const MISSING = "This position no longer exists.";

export function changeStatusText(set: { status: string; problem: string | null; effectiveOn: string }, today: string): string {
  if (set.status === "DRAFT") return "Draft";
  if (set.status === "SUBMITTED") return "Waiting for approval";
  if (set.status === "SCHEDULED") return set.problem ? "Could not take effect" : set.effectiveOn > today ? "Scheduled" : "Taking effect";
  if (set.status === "APPLIED") return "In effect";
  return set.status === "DECLINED" ? "Declined" : "Cancelled";
}

/** The structure with these lines in place. The original is not touched. */
export function withLines(org: OrgSnapshot, lines: readonly Line[]): OrgSnapshot {
  if (!lines.length) return org;
  const positions = new Map(org.positions);
  for (const l of lines) {
    const p = positions.get(l.positionId);
    if (p) positions.set(p.id, { ...p, reportsToPositionId: l.reportsToPositionId });
  }
  return { ...org, positions };
}

export const seatName = (p: Pick<SnapshotPosition, "title" | "code"> | undefined) => (p ? `${p.title}${p.code ? ` (${p.code})` : ""}` : "a position that no longer exists");

/**
 * What stops these lines from taking effect together. The whole set is judged
 * as one, so two moves that only make sense side by side are allowed, and two
 * that only make a circle side by side are not.
 */
export function checkLines(org: OrgSnapshot, lines: readonly PlannedLine[]): LineProblem[] {
  const out: LineProblem[] = [];
  const after = withLines(org, lines).positions;
  for (const l of lines) {
    const say = (text: string) => out.push({ positionId: l.positionId, text });
    const seat = org.positions.get(l.positionId);
    const boss = l.reportsToPositionId ? org.positions.get(l.reportsToPositionId) : null;
    if (!seat) { say(MISSING); continue; }
    if (!seat.isActive) { say(`${seatName(seat)} is not in use.`); continue; }
    if (l.reportsToPositionId && !boss) { say(`The position ${seatName(seat)} would report to no longer exists.`); continue; }
    if (boss && !boss.isActive) { say(`${seatName(boss)} is not in use, so ${seatName(seat)} can't report to it.`); continue; }
    if (seat.reportsToPositionId !== l.from && seat.reportsToPositionId !== l.reportsToPositionId) {
      say(`Who ${seatName(seat)} reports to has changed since this was prepared. It is now ${seat.reportsToPositionId ? seatName(org.positions.get(seat.reportsToPositionId)) : "nobody"}.`);
      continue;
    }
    if (wouldCreateReportingLoop(after, seat.id, l.reportsToPositionId)) say(`${seatName(seat)} would report to ${seatName(boss ?? undefined)}, which already answers to it. That makes a circle.`);
  }
  return out;
}

/** Scheduled sets due by `day`, earliest first, laid over the current lines. */
export function plannedBy(org: OrgSnapshot, scheduled: readonly { effectiveOn: string; lines: readonly Line[] }[], day: string): OrgSnapshot {
  return withLines(org, scheduled.filter((s) => s.effectiveOn <= day).sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn)).flatMap((s) => s.lines));
}

/**
 * The line in force at the end of `day`: the oldest one replaced after it.
 * Undefined when nothing was replaced later, so the current line still holds.
 */
export function lineAtEndOf(day: string, replaced: readonly { on: string; at: number; reportsToPositionId: string | null }[]): string | null | undefined {
  const later = replaced.filter((r) => r.on > day).sort((a, b) => a.at - b.at)[0];
  return later ? later.reportsToPositionId : undefined;
}

/** Why this person may not decide on it, or null. `others`: someone else could. */
export function cannotDecideChange(viewer: { userId: string; positionIds: readonly string[] }, set: { createdByUserId: string; positionIds: readonly string[] }, others: boolean): string | null {
  if (!others) return null;
  if (viewer.userId === set.createdByUserId) return "You prepared this, so someone else has to approve it.";
  if (viewer.positionIds.some((id) => set.positionIds.includes(id))) return "This moves your own position, so someone else has to approve it.";
  return null;
}
