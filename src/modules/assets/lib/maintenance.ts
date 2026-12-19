/** Asset maintenance: kinds, due dates and how close each schedule is. */

export const MAINTENANCE_KINDS = ["SERVICE", "REPAIR", "INSPECTION", "OTHER"] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];
export const MAINTENANCE_KIND_LABELS: Record<MaintenanceKind, string> = {
  SERVICE: "Service",
  REPAIR: "Repair",
  INSPECTION: "Inspection",
  OTHER: "Other",
};
export const isMaintenanceKind = (v: unknown): v is MaintenanceKind => (MAINTENANCE_KINDS as readonly unknown[]).includes(v);

/** How many days ahead a schedule counts as "due soon". */
export const DUE_SOON_DAYS = 30;

/** ISO date plus whole months, kept inside the month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10);
}

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export type DueState = { state: "overdue" | "soon" | "later"; days: number; label: string };

/** Where a due date stands against today (both ISO dates). */
export function dueState(nextDueOn: string, today: string): DueState {
  const days = dayNumber(nextDueOn) - dayNumber(today);
  if (days < 0) return { state: "overdue", days, label: days === -1 ? "1 day overdue" : `${-days} days overdue` };
  if (days === 0) return { state: "soon", days, label: "Due today" };
  if (days <= DUE_SOON_DAYS) return { state: "soon", days, label: days === 1 ? "Due tomorrow" : `Due in ${days} days` };
  return { state: "later", days, label: `Due in ${days} days` };
}

/** A visit that satisfies a schedule moves it on from the visit, never backwards. */
export function nextDueAfterVisit(current: string, performedOn: string, everyMonths: number): string {
  const fromVisit = addMonths(performedOn, everyMonths);
  return fromVisit > current ? fromVisit : current;
}

export function everyLabel(months: number): string {
  if (months === 12) return "Every year";
  if (months % 12 === 0) return `Every ${months / 12} years`;
  return months === 1 ? "Every month" : `Every ${months} months`;
}
