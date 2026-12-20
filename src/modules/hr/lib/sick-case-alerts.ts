/**
 * Alerts on sick leave cases (extended sick leave, step 7). Pure and
 * client-safe: the loader gathers each open case's facts, this decides what
 * needs someone and by when. Each alert has a fixed id per case and kind, so
 * it shows once and goes when the thing is done.
 */

export const SICK_CASE_ALERT_SETTING_CODE = "hr.sickCaseAlerts";

export type SickCaseAlertSettings = {
  /** Show a review this many days before it is due. */
  reviewWarningDays: number;
  /** Show a certificate this many days before it runs out. */
  certificateWarningDays: number;
  /** Show the NIS claim this many days before its deadline, until a claim is sent. */
  nisWarningDays: number;
  /** A case looks ready to close this many days after its last sick day. */
  readyToCloseDays: number;
};

export const DEFAULT_SICK_CASE_ALERTS: SickCaseAlertSettings = {
  reviewWarningDays: 7,
  certificateWarningDays: 3,
  nisWarningDays: 3,
  readyToCloseDays: 7,
};

const LIMITS: Record<keyof SickCaseAlertSettings, [number, number, string]> = {
  reviewWarningDays: [0, 60, "Review warning"],
  certificateWarningDays: [0, 60, "Certificate warning"],
  nisWarningDays: [0, 60, "NIS claim warning"],
  readyToCloseDays: [1, 365, "Ready to close after"],
};

/** Reads a saved value; anything missing or out of range takes its default. */
export function parseSickCaseAlerts(value: unknown): SickCaseAlertSettings {
  const saved = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const out = { ...DEFAULT_SICK_CASE_ALERTS };
  for (const key of Object.keys(LIMITS) as (keyof SickCaseAlertSettings)[]) {
    const [min, max] = LIMITS[key];
    const n = Number(saved[key]);
    if (Number.isInteger(n) && n >= min && n <= max) out[key] = n;
  }
  return out;
}

/** Checks the form: whole days within each limit. */
export function checkSickCaseAlerts(raw: Record<string, unknown>): { ok: true; settings: SickCaseAlertSettings } | { ok: false; message: string } {
  const out = { ...DEFAULT_SICK_CASE_ALERTS };
  for (const key of Object.keys(LIMITS) as (keyof SickCaseAlertSettings)[]) {
    const [min, max, label] = LIMITS[key];
    const value = raw[key];
    if (value == null || value === "") continue;
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) return { ok: false, message: `${label}: a whole number of days from ${min} to ${max}.` };
    out[key] = n;
  }
  return { ok: true, settings: out };
}

export type SickCaseAlertKind = "decide" | "review" | "certificate" | "nis-claim" | "close";

export const SICK_CASE_ALERT_LABELS: Record<SickCaseAlertKind, string> = {
  decide: "Pay held until decided",
  review: "Review due",
  certificate: "Certificate runs out",
  "nis-claim": "NIS claim not sent",
  close: "Ready to close",
};

export type SickCaseFacts = {
  caseId: string;
  caseNumber: string;
  employeeId: string;
  employeeName: string;
  /** Last day of the case's approved or recorded sick leave. */
  lastDay: string;
  /** First day of extended leave not decided yet; null when all are decided. */
  firstUndecided: string | null;
  undecidedDays: number;
  /** A decision is waiting for approval. */
  decisionWaiting: boolean;
  /** Next review day, from the current stage's "review every N days"; null when none. */
  reviewDue: string | null;
  /** The latest day a medical certificate on the case covers; null when none says. */
  certificateEnds: string | null;
  /** Last day to claim NIS sickness benefit. */
  nisDeadline: string;
  /** A claim has been sent (any status past Not started). */
  nisClaimSent: boolean;
};

export type SickCaseAlert = {
  id: string;
  kind: SickCaseAlertKind;
  caseId: string;
  caseNumber: string;
  employeeId: string;
  employeeName: string;
  /** The day it is about; may be past. */
  dueOn: string;
  title: string;
  reason: string;
};

function utc(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
}
export function addDays(day: string, days: number): string {
  return new Date(utc(day) + days * 86_400_000).toISOString().slice(0, 10);
}
const fmt = (day: string) => new Date(`${day}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** What one open case needs now, most pressing first. */
export function sickCaseAlerts(facts: SickCaseFacts, today: string, settings: SickCaseAlertSettings): SickCaseAlert[] {
  const out: SickCaseAlert[] = [];
  const base = { caseId: facts.caseId, caseNumber: facts.caseNumber, employeeId: facts.employeeId, employeeName: facts.employeeName };
  const add = (kind: SickCaseAlertKind, dueOn: string, title: string, reason: string) =>
    out.push({ ...base, id: `sick-${kind}-${facts.caseId}`, kind, dueOn, title, reason });

  // Pay is held (nothing paid) until someone decides: shown from the first held day.
  if (facts.firstUndecided && !facts.decisionWaiting && facts.firstUndecided <= addDays(today, 7)) {
    add(
      "decide",
      facts.firstUndecided,
      `Decide extended sick pay · ${facts.employeeName}`,
      `${facts.undecidedDays} day${facts.undecidedDays === 1 ? "" : "s"} from ${fmt(facts.firstUndecided)} held with no pay until decided · ${facts.caseNumber}`,
    );
  }
  if (facts.reviewDue && facts.reviewDue <= addDays(today, settings.reviewWarningDays)) {
    add("review", facts.reviewDue, `Review sick leave · ${facts.employeeName}`, `Review due ${fmt(facts.reviewDue)} · ${facts.caseNumber}`);
  }
  // A certificate matters only while the absence goes on past it.
  if (facts.certificateEnds && facts.certificateEnds < facts.lastDay && facts.certificateEnds <= addDays(today, settings.certificateWarningDays)) {
    add(
      "certificate",
      facts.certificateEnds,
      `Certificate ${facts.certificateEnds < today ? "ran out" : "runs out"} · ${facts.employeeName}`,
      `Covers to ${fmt(facts.certificateEnds)}; sick leave goes on to ${fmt(facts.lastDay)} · ${facts.caseNumber}`,
    );
  }
  if (!facts.nisClaimSent && facts.nisDeadline <= addDays(today, settings.nisWarningDays)) {
    add("nis-claim", facts.nisDeadline, `Send the NIS claim · ${facts.employeeName}`, `Claim sickness benefit by ${fmt(facts.nisDeadline)} · ${facts.caseNumber}`);
  }
  const closeFrom = addDays(facts.lastDay, settings.readyToCloseDays);
  if (!facts.firstUndecided && !facts.decisionWaiting && closeFrom <= today) {
    add("close", closeFrom, `Close the sick leave case · ${facts.employeeName}`, `Last sick day ${fmt(facts.lastDay)}, nothing left to decide · ${facts.caseNumber}`);
  }
  return out.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/**
 * The next review: `every` days after the last review, or after the current
 * stage began when there was none. Null when the stage has no reviews or the
 * absence ended before it would fall.
 */
export function nextReviewDay(input: { stageStart: string | null; every: number | null; lastReview: string | null; lastDay: string }): string | null {
  if (!input.stageStart || !input.every || input.every < 1) return null;
  const from = input.lastReview && input.lastReview > input.stageStart ? input.lastReview : input.stageStart;
  const due = addDays(from, input.every);
  return due <= input.lastDay ? due : null;
}

/** Whether a case may close now: nothing waiting and nothing undecided. */
export function closeRefusal(facts: { status: string; undecidedDays: number; decisionWaiting: boolean }): string | null {
  if (facts.status === "CLOSED") return "This case is already closed.";
  if (facts.decisionWaiting) return "A decision is waiting for approval. Finish or withdraw it first.";
  if (facts.undecidedDays > 0) return "Some extended days are not decided yet, so their pay is still held. Decide them first.";
  return null;
}
