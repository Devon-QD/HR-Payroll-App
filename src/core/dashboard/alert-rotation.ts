/**
 * Which alerts take turns on Home's Needs you card (Settings → Branding &
 * sign-in page → Rotating alerts on Home). Organisation-wide. It only decides
 * what rotates: an alert left out still shows in focus when it is first, in
 * Up next and in the full list.
 */
export const ALERT_ROTATION_SETTING_CODE = "ui.home_alert_rotation";

/** The kinds that are about a person, so several can be alike. */
export const ROTATING_KINDS = ["probation", "contracts", "leave", "lifecycle"] as const;
export type RotatingKind = (typeof ROTATING_KINDS)[number];

export const ROTATING_KIND_LABELS: Record<RotatingKind, string> = {
  probation: "Probations ending",
  contracts: "Contracts ending",
  leave: "Leave to approve",
  lifecycle: "Hire and exit tasks",
};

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

/** "Probations ending, Leave to approve; within 7 days", for the toast and the audit trail. */
export function describeAlertRotation({ kinds, withinDays }: AlertRotation): string {
  if (kinds.length === 0) return "none";
  const names = kinds.map((kind) => ROTATING_KIND_LABELS[kind]).join(", ");
  return withinDays === null ? names : `${names}; within ${withinDays} days`;
}

/** Whether this alert may take turns. Overdue ones are always close enough; undated ones only with "Any date". */
export function mayRotate(
  item: { category: string; personName?: string; dueInDays?: number },
  { kinds, withinDays }: AlertRotation,
): boolean {
  if (!item.personName || !(kinds as readonly string[]).includes(item.category)) return false;
  return withinDays === null || (item.dueInDays !== undefined && item.dueInDays <= withinDays);
}
