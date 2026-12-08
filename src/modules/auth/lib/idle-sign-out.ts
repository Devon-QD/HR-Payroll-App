/**
 * Idle sign-out for people who can change payroll or administration
 * (audit M19): an unattended PC should not stay signed in all day.
 *
 * It is driven by the browser, from real pointer and keyboard activity,
 * because background polling (notification bell, navigation counts) keeps
 * the server-side session "seen" even when nobody is at the desk.
 */
export const IDLE_SIGN_OUT_PERMISSIONS = [
  "payroll.manage",
  "payroll.pay_runs.prepare",
  "payroll.pay_runs.approve",
  "payroll.payment_batches.approve",
  "payroll.payment_batches.export",
  "administration.manage",
] as const;

/** Signed out after this long with no pointer or keyboard activity. */
export const IDLE_SIGN_OUT_AFTER_MS = 30 * 60 * 1000;
/** A warning is shown this long before the sign-out. */
export const IDLE_SIGN_OUT_WARNING_MS = 2 * 60 * 1000;

/** Shared by every tab of the app in this browser. */
export const IDLE_LAST_ACTIVITY_STORAGE_KEY = "ec.lastActivityAt";

export type IdlePhase = "active" | "warning" | "expired";

export function resolveIdlePhase(
  nowMs: number,
  lastActivityMs: number,
  limitMs: number = IDLE_SIGN_OUT_AFTER_MS,
  warningMs: number = IDLE_SIGN_OUT_WARNING_MS,
): IdlePhase {
  const idleFor = nowMs - lastActivityMs;
  if (idleFor >= limitMs) return "expired";
  if (idleFor >= limitMs - warningMs) return "warning";
  return "active";
}

/**
 * The newest activity time known: this tab's own, or another tab's as
 * written to shared storage. Unreadable or future values are ignored.
 */
export function latestActivity(
  ownMs: number,
  storedValue: string | null,
  nowMs: number,
): number {
  const stored = storedValue ? Number(storedValue) : Number.NaN;
  if (!Number.isFinite(stored) || stored > nowMs) return ownMs;
  return Math.max(ownMs, stored);
}
