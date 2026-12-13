/** Planned job changes: words and rules shared by the form and the service (client-safe). */

export const PLACEMENTS = ["MOVE", "BESIDE"] as const;
export type Placement = (typeof PLACEMENTS)[number];

/** Each kind either takes them out of their position, or adds one beside it for a time. */
export const JOB_CHANGE_KINDS = {
  TRANSFER: { label: "Transfer", placement: "MOVE" },
  PROMOTION: { label: "Promotion", placement: "MOVE" },
  DEMOTION: { label: "Demotion", placement: "MOVE" },
  REASSIGNMENT: { label: "Reassignment", placement: "MOVE" },
  RETURN_TO_SUBSTANTIVE: { label: "Return to their own position", placement: "MOVE" },
  OTHER: { label: "Other move", placement: "MOVE" },
  ACTING_APPOINTMENT: { label: "Acting appointment", placement: "BESIDE" },
  TEMPORARY_ASSIGNMENT: { label: "Temporary assignment", placement: "BESIDE" },
  SECONDMENT: { label: "Secondment", placement: "BESIDE" },
} as const satisfies Record<string, { label: string; placement: Placement }>;
export type JobChangeKind = keyof typeof JOB_CHANGE_KINDS;

export const isJobChangeKind = (value: unknown): value is JobChangeKind => typeof value === "string" && Object.hasOwn(JOB_CHANGE_KINDS, value);
export const kindLabel = (value: string) => (isJobChangeKind(value) ? JOB_CHANGE_KINDS[value].label : value.replaceAll("_", " ").toLowerCase());
export const placementOf = (kind: JobChangeKind): Placement => JOB_CHANGE_KINDS[kind].placement;

export const JOB_CHANGE_STATUS = {
  PROPOSED: "Waiting for approval",
  APPROVED: "Approved",
  APPLIED: "In effect",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
} as const;
export type JobChangeStatus = keyof typeof JOB_CHANGE_STATUS;

/** What the badge says. An extra position is over once its last day has passed. */
export function statusLabel(change: { status: string; placement: string; effectiveFrom: string; effectiveTo: string | null; problem: string | null }, today: string): string {
  if (change.problem && (change.status === "APPROVED" || change.status === "APPLIED")) return "Needs attention";
  if (change.status === "APPROVED") return "Approved, not started";
  if (change.status === "APPLIED") return change.placement === "MOVE" ? "Done" : change.effectiveTo && change.effectiveTo < today ? "Ended" : "In effect";
  return JOB_CHANGE_STATUS[change.status as JobChangeStatus] ?? change.status;
}

export type JobChangeInput = {
  employeeId: string;
  kind: string;
  effectiveFrom: string;
  effectiveTo: string;
  departmentId: string;
  positionId: string;
  reportsToPositionId: string;
  referenceNumber: string;
  reason: string;
  notes: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

/** The first thing wrong with what was typed, or null. Whether it fits the person is for the service. */
export function jobChangeProblem(input: JobChangeInput, today: string): string | null {
  if (!isJobChangeKind(input.kind)) return "Choose what kind of change it is.";
  if (!isDay(input.effectiveFrom)) return "Enter the day it takes effect.";
  if (!input.departmentId) return "Choose the department.";
  const beside = placementOf(input.kind) === "BESIDE";
  if (beside && !input.positionId) return "Choose the position.";
  if (beside && !isDay(input.effectiveTo)) return "Enter the last day. It ends by itself after that.";
  if (beside && input.effectiveTo < input.effectiveFrom) return "The last day is before the first day.";
  if (beside && input.effectiveTo < today) return "That has already ended.";
  if (input.reason.length < 5) return "Give the reason.";
  return null;
}

/** Why this person may not decide on it, or null. */
export function cannotDecide(input: { userId: string; employeeId: string | null }, change: { proposedByUserId: string; employeeId: string }, othersCanDecide: boolean): string | null {
  if (input.employeeId === change.employeeId) return "This is about you, so someone else has to decide.";
  if (input.userId === change.proposedByUserId && othersCanDecide) return "You proposed this, so someone else has to approve it.";
  return null;
}

export const IMPACT_AREAS = ["REPORTING", "APPROVALS", "AUTHORITY", "APPRAISALS", "ACCESS", "EQUIPMENT", "OFFICE", "PAY", "LEAVE", "JOB_DESCRIPTION", "POLICIES", "PENDING"] as const;
export type ImpactArea = (typeof IMPACT_AREAS)[number];
export const IMPACT_LABEL: Record<ImpactArea, string> = {
  REPORTING: "Who reports to whom",
  APPROVALS: "Leave approvals",
  AUTHORITY: "Signing authority",
  APPRAISALS: "Appraisals and probation",
  ACCESS: "What they can open in the app",
  EQUIPMENT: "Equipment",
  OFFICE: "Place of work",
  PAY: "Pay and contract",
  LEAVE: "Leave entitlement",
  JOB_DESCRIPTION: "Job description",
  POLICIES: "Policies",
  PENDING: "Work waiting for them",
};

/**
 * SAME: nothing changes. AUTO: changes by itself on the day. HAND: someone has
 * to do something. RISK: something would stop working. UNKNOWN: it could not be read.
 */
export type ImpactState = "SAME" | "AUTO" | "HAND" | "RISK" | "UNKNOWN";
export const IMPACT_STATE_LABEL: Record<ImpactState, string> = { SAME: "No change", AUTO: "Changes by itself", HAND: "To do by hand", RISK: "Check this", UNKNOWN: "Not known" };
export type ImpactRow = { area: ImpactArea; state: ImpactState; text: string; lines: string[]; href: string | null; link: string | null };

const RANK: Record<ImpactState, number> = { RISK: 0, UNKNOWN: 1, HAND: 2, AUTO: 3, SAME: 4 };
export const sortImpact = (rows: readonly ImpactRow[]): ImpactRow[] => [...rows].sort((a, b) => RANK[a.state] - RANK[b.state] || IMPACT_AREAS.indexOf(a.area) - IMPACT_AREAS.indexOf(b.area));

/** Stored with the approval, so an unknown shape must not break the page. */
export function parseImpact(value: unknown): ImpactRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row): ImpactRow[] => {
    const r = row as Partial<ImpactRow> | null;
    if (!r || !IMPACT_AREAS.includes(r.area as ImpactArea) || !Object.hasOwn(RANK, String(r.state)) || typeof r.text !== "string") return [];
    return [{ area: r.area!, state: r.state!, text: r.text, lines: Array.isArray(r.lines) ? r.lines.filter((l): l is string => typeof l === "string") : [], href: typeof r.href === "string" ? r.href : null, link: typeof r.link === "string" ? r.link : null }];
  });
}
