/**
 * Which alerts take turns on Home's Needs you card. Each person chooses for
 * their own Home in Customise Home (stored on their Home layout). Someone who
 * has never chosen gets the organisation's earlier site-wide choice
 * (`ui.home_alert_rotation`, kept read-only as the starting point), else
 * everything. It only decides what rotates: an alert left out still shows in
 * focus when it is first, in Up next and in the full list.
 */
export const ALERT_ROTATION_SETTING_CODE = "ui.home_alert_rotation";

export const ROTATING_KINDS = [
  "probation",
  "contracts",
  "documents",
  "leave",
  "lifecycle",
  "changes",
  "approvals",
  "payroll",
  "assets",
] as const;
export type RotatingKind = (typeof ROTATING_KINDS)[number];

export const ROTATING_KIND_LABELS: Record<RotatingKind, string> = {
  probation: "Probations ending",
  contracts: "Contracts ending",
  documents: "Documents running out",
  leave: "Leave to approve",
  lifecycle: "Hire and exit tasks",
  changes: "Details changes",
  approvals: "Approvals and reviews",
  payroll: "Payroll and filing",
  assets: "Asset and stock reminders",
};

export const ROTATING_KIND_HINTS: Record<RotatingKind, string> = {
  probation: "Probations ending soon, or ended without a decision.",
  contracts: "Contracts that have ended or end soon.",
  documents: "Licences, permits, certificates and training that have run out or soon will.",
  leave: "Requests waiting for you.",
  lifecycle: "Joining and leaving tasks given to you.",
  changes: "Each person's request to change their details.",
  approvals: "New people or assets to approve, access review, appraisals, open cases, incomplete files.",
  payroll: "Open pay periods, NIS, PAYE and TD4 due, payslips not delivered, failed payments, people who can't be paid.",
  assets: "Overdue loans, warranties ending, assets in repair, stock to reorder.",
};

/**
 * Kinds made of reminders rather than one alert per person. Theirs often have
 * no date: those are about now, so they always count as close.
 */
const REMINDER_KINDS: ReadonlySet<RotatingKind> = new Set(["approvals", "payroll", "assets"]);

const PAYROLL_IDS = new Set([
  "open-pay-run",
  "payslips-undelivered",
  "payment-exceptions",
  "payroll-not-ready",
  "statutory-filing",
  "td4-due",
]);
const APPROVAL_FOLLOW_UP_IDS = new Set(["missing-documents", "appraisals-waiting", "open-cases"]);
const PERSON_KINDS = new Set(["probation", "contracts", "documents", "leave", "lifecycle"]);

/** Days ahead that count as close enough; null is any date. */
export const ROTATION_WINDOWS = [null, 7, 14, 30] as const;
export type RotationWindow = (typeof ROTATION_WINDOWS)[number];

export type AlertRotation = { kinds: RotatingKind[]; withinDays: RotationWindow };

export const DEFAULT_ALERT_ROTATION: AlertRotation = {
  kinds: [...ROTATING_KINDS],
  withinDays: null,
};

export function rotationWindowLabel(days: RotationWindow): string {
  return days === null ? "Any date" : `Within ${days} days`;
}

/** Reads a saved value. Anything missing or unknown falls back to the default for that part. */
export function parseAlertRotation(value: unknown): AlertRotation {
  const saved = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const kinds = saved.kinds;
  return {
    // An empty list is a real choice: nothing rotates.
    kinds: Array.isArray(kinds)
      ? ROTATING_KINDS.filter((kind) => kinds.includes(kind))
      : [...DEFAULT_ALERT_ROTATION.kinds],
    withinDays: ROTATION_WINDOWS.find((days) => days === saved.withinDays) ?? null,
  };
}

/**
 * Kinds added from 18 Dec 2026 on, after the organisation-wide choice could last be
 * saved. A saved organisation choice never had the chance to tick them, so
 * they start on (owner's decision). A person's own choice is kept exactly.
 */
const KINDS_ADDED_LATER: readonly RotatingKind[] = ["documents", "changes", "approvals", "payroll", "assets"];

/** The person's own choice when they have made one, else the organisation's, else everything. */
export function resolveAlertRotation(personal: unknown, organisation: unknown): AlertRotation {
  if (personal && typeof personal === "object") return parseAlertRotation(personal);
  if (organisation && typeof organisation === "object") {
    const saved = parseAlertRotation(organisation);
    return {
      ...saved,
      kinds: ROTATING_KINDS.filter((kind) => saved.kinds.includes(kind) || KINDS_ADDED_LATER.includes(kind)),
    };
  }
  return DEFAULT_ALERT_ROTATION;
}

/** "Probations ending, Leave to approve; within 7 days", for messages. */
export function describeAlertRotation({ kinds, withinDays }: AlertRotation): string {
  if (kinds.length === 0) return "none";
  const names = kinds.map((kind) => ROTATING_KIND_LABELS[kind]).join(", ");
  return withinDays === null ? names : `${names}; within ${withinDays} days`;
}

type RotationItem = { id: string; category: string; personName?: string; dueInDays?: number };

/** Which rotating kind an alert belongs to; null for alerts that never take turns. */
export function rotationKindOf(item: RotationItem): RotatingKind | null {
  if (PERSON_KINDS.has(item.category)) return item.personName ? (item.category as RotatingKind) : null;
  if (item.category === "changes") return item.personName ? "changes" : "approvals";
  if (item.category === "assets") return "assets";
  if (item.category === "follow-up") {
    if (PAYROLL_IDS.has(item.id)) return "payroll";
    if (APPROVAL_FOLLOW_UP_IDS.has(item.id)) return "approvals";
  }
  return null;
}

/**
 * Whether this alert may take turns. Overdue ones are always close enough.
 * Undated ones: reminders always, alerts about a person only with "Any date".
 */
export function mayRotate(item: RotationItem, { kinds, withinDays }: AlertRotation): boolean {
  const kind = rotationKindOf(item);
  if (!kind || !kinds.includes(kind)) return false;
  if (withinDays === null) return true;
  if (item.dueInDays === undefined) return REMINDER_KINDS.has(kind);
  return item.dueInDays <= withinDays;
}
