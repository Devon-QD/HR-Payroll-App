/**
 * Employment milestones: a generalisation of the register's "Nearing end".
 * Built only from recorded dates; nothing is predicted or invented. A past
 * probation end is never treated as a confirmed appointment.
 */
import type { MilestoneKind, MilestoneSettings } from "./config-document";
import { MILESTONE_KINDS } from "./config-document";

export type MilestoneState =
  /** Later than the due-soon window. */
  | "UPCOMING"
  /** Within the due-soon window. */
  | "DUE_SOON"
  /** Date passed and the record still needs an authorised decision. */
  | "OVERDUE"
  /** Settled by a recorded event (renewed, ended). */
  | "COMPLETED"
  /** Date passed; no decision is recorded (e.g. probation not confirmed). */
  | "PASSED";

export type Milestone = {
  kind: MilestoneKind;
  label: string;
  date: string;
  daysUntil: number;
  state: MilestoneState;
  /** Short status text ("12 days remaining", "Renewed", ...). */
  detail: string;
};

export type MilestoneInput = {
  recordKind: "CONTRACT" | "CONCURRENT";
  modelCode: string;
  /** Model has a defined end date. */
  hasEndDate: boolean;
  legacyContractType: string | null;
  status: string;
  isCurrent: boolean;
  endDate: string | null;
  terminationDate?: string | null;
  probationEndDate: string | null;
  /** A recorded decision confirmed the appointment. */
  probationConfirmed?: boolean;
  /** A renewal or extension follows this record. */
  hasContinuation: boolean;
  nextIncrementDate?: string | null;
  retirementDate?: string | null;
};

const ENDED_STATUSES = new Set(["EXPIRED", "TERMINATED", "SUPERSEDED", "CANCELLED", "ENDED"]);
const DAY = 24 * 60 * 60 * 1000;

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00.000Z`);
  const to = Date.parse(`${toIso}T00:00:00.000Z`);
  return Math.round((to - from) / DAY);
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00.000Z`) + days * DAY).toISOString().slice(0, 10);
}

export function formatDaysDetail(days: number, endedWord = "Expired"): string {
  if (days < 0) {
    const elapsed = Math.abs(days);
    return elapsed === 1 ? `${endedWord} 1 day ago` : `${endedWord} ${elapsed} days ago`;
  }
  if (days === 0) return "Today";
  return days === 1 ? "1 day remaining" : `${days} days remaining`;
}

const KIND_LABEL = Object.fromEntries(MILESTONE_KINDS.map((kind) => [kind.key, kind.label])) as Record<MilestoneKind, string>;

function timeState(days: number, dueSoonDays: number): MilestoneState {
  if (days < 0) return "OVERDUE";
  if (days <= dueSoonDays) return "DUE_SOON";
  return "UPCOMING";
}

export function computeMilestones(
  input: MilestoneInput,
  settings: MilestoneSettings,
  today: string,
): Milestone[] {
  const enabled = new Set(settings.kinds);
  const out: Milestone[] = [];
  const isLive = input.isCurrent && !ENDED_STATUSES.has(input.status);
  const isEnded = ENDED_STATUSES.has(input.status);
  const effectiveEnd =
    input.endDate && input.terminationDate && input.terminationDate < input.endDate
      ? input.terminationDate
      : input.endDate;

  // Expiration (never fabricated: only with a recorded end date).
  if (effectiveEnd) {
    const kind: MilestoneKind =
      input.recordKind === "CONCURRENT"
        ? "ACTING_EXPIRY"
        : input.modelCode === "TEMPORARY" || input.legacyContractType === "TEMPORARY"
          ? "TEMPORARY_EXPIRY"
          : "CONTRACT_EXPIRY";
    if (enabled.has(kind)) {
      const days = daysBetween(today, effectiveEnd);
      let state: MilestoneState;
      let detail: string;
      if (input.hasContinuation) {
        state = "COMPLETED";
        detail = "Renewed";
      } else if (isEnded || (!isLive && days < 0)) {
        state = "COMPLETED";
        detail = formatDaysDetail(days, "Ended");
      } else {
        state = timeState(days, settings.dueSoonDays);
        detail = formatDaysDetail(days);
      }
      out.push({ kind, label: KIND_LABEL[kind], date: effectiveEnd, daysUntil: days, state, detail });
    }

    // Renewal review: only for live contract-backed records with an end date.
    if (
      enabled.has("RENEWAL_REVIEW") &&
      input.recordKind === "CONTRACT" &&
      input.hasEndDate &&
      isLive &&
      !input.hasContinuation &&
      daysBetween(today, effectiveEnd) >= 0
    ) {
      const reviewDate = addDays(effectiveEnd, -settings.renewalReviewDays);
      const days = daysBetween(today, reviewDate);
      out.push({
        kind: "RENEWAL_REVIEW",
        label: KIND_LABEL.RENEWAL_REVIEW,
        date: reviewDate,
        daysUntil: days,
        state: days < 0 ? "DUE_SOON" : timeState(days, settings.dueSoonDays),
        detail: days < 0 ? "Review renewal now" : formatDaysDetail(days),
      });
    }
  }

  if (input.probationEndDate && enabled.has("PROBATION_END") && !isEnded) {
    const days = daysBetween(today, input.probationEndDate);
    out.push({
      kind: "PROBATION_END",
      label: KIND_LABEL.PROBATION_END,
      date: input.probationEndDate,
      daysUntil: days,
      // Reaching the date is not a confirmation. Shortly after, it needs a
      // decision; later it is only informational.
      state: input.probationConfirmed ? "COMPLETED" : days < 0 ? (isLive && days >= -settings.dueSoonDays ? "OVERDUE" : "PASSED") : timeState(days, settings.dueSoonDays),
      detail: input.probationConfirmed ? "Appointment confirmed" : days < 0 ? "Period ended · confirmation not recorded" : formatDaysDetail(days),
    });
  }

  if (input.nextIncrementDate && enabled.has("SALARY_INCREMENT") && isLive) {
    const days = daysBetween(today, input.nextIncrementDate);
    out.push({
      kind: "SALARY_INCREMENT",
      label: KIND_LABEL.SALARY_INCREMENT,
      date: input.nextIncrementDate,
      daysUntil: days,
      state: timeState(days, settings.dueSoonDays),
      detail: days < 0 ? "Date passed · not updated" : formatDaysDetail(days),
    });
  }

  if (input.retirementDate && enabled.has("RETIREMENT") && isLive) {
    const days = daysBetween(today, input.retirementDate);
    out.push({
      kind: "RETIREMENT",
      label: KIND_LABEL.RETIREMENT,
      date: input.retirementDate,
      daysUntil: days,
      state: timeState(days, Math.max(settings.dueSoonDays, 180)),
      detail: formatDaysDetail(days, "Passed"),
    });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const ACTIONABLE: ReadonlySet<MilestoneState> = new Set(["OVERDUE", "DUE_SOON", "UPCOMING"]);

/** The milestone to show in a register cell or header chip. */
export function nextMilestone(
  milestones: readonly Milestone[],
  settings: Pick<MilestoneSettings, "kinds">,
): Milestone | null {
  const priority = (kind: MilestoneKind) => {
    const index = settings.kinds.indexOf(kind);
    return index === -1 ? 99 : index;
  };
  const stateRank = (state: MilestoneState) => (state === "OVERDUE" ? 0 : state === "DUE_SOON" ? 1 : 2);
  const candidates = milestones.filter((milestone) => ACTIONABLE.has(milestone.state));
  if (candidates.length === 0) return null;
  return [...candidates].sort(
    (a, b) =>
      stateRank(a.state) - stateRank(b.state) ||
      a.date.localeCompare(b.date) ||
      priority(a.kind) - priority(b.kind),
  )[0];
}

export const MILESTONE_STATE_LABELS: Record<MilestoneState, string> = {
  UPCOMING: "Upcoming",
  DUE_SOON: "Due soon",
  OVERDUE: "Action overdue",
  COMPLETED: "Completed",
  PASSED: "Passed",
};

export function milestoneTone(state: MilestoneState): "success" | "warning" | "destructive" | "neutral" {
  switch (state) {
    case "OVERDUE":
      return "destructive";
    case "DUE_SOON":
      return "warning";
    case "UPCOMING":
      return "success";
    default:
      return "neutral";
  }
}
