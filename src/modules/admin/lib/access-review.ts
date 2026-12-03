/**
 * Quarterly access review (roadmap O10): every active account with its roles,
 * flagged where it needs a look. Client-safe and pure.
 */

import { isMfaRequiredFor } from "@/src/modules/auth/lib/mfa-policy";

export const ACCESS_REVIEW_INTERVAL_DAYS = 90;
export const STALE_SIGN_IN_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type AccessReviewFlag =
  | "PRIVILEGED_WITHOUT_MFA"
  | "NO_RECENT_SIGN_IN"
  | "NEVER_SIGNED_IN"
  | "EMPLOYEE_LEFT"
  | "ROLE_EXPIRED";

export const FLAG_LABELS: Record<AccessReviewFlag, string> = {
  PRIVILEGED_WITHOUT_MFA: "Privileged access without two-step verification",
  NO_RECENT_SIGN_IN: `No sign-in for ${STALE_SIGN_IN_DAYS}+ days`,
  NEVER_SIGNED_IN: "Never signed in",
  EMPLOYEE_LEFT: "Employee has left but the account is active",
  ROLE_EXPIRED: "A role's end date has passed",
};

export type AccessReviewUserInput = {
  id: string;
  name: string;
  email: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  mfaActive: boolean;
  employeeLeft: boolean;
  roles: Array<{ code: string; name: string; effectiveUntil: Date | null }>;
  permissions: string[];
};

export type AccessReviewRow = {
  id: string;
  name: string;
  email: string;
  lastLoginAt: string | null;
  privileged: boolean;
  mfaActive: boolean;
  roles: Array<{ code: string; name: string; expired: boolean }>;
  flags: AccessReviewFlag[];
};

export function reviewUser(user: AccessReviewUserInput, now: Date): AccessReviewRow {
  const privileged = isMfaRequiredFor({ roleCodes: user.roles.map((role) => role.code), permissions: user.permissions });
  const flags: AccessReviewFlag[] = [];
  if (privileged && !user.mfaActive) flags.push("PRIVILEGED_WITHOUT_MFA");
  if (user.employeeLeft) flags.push("EMPLOYEE_LEFT");
  if (!user.lastLoginAt) {
    if (now.getTime() - user.createdAt.getTime() > STALE_SIGN_IN_DAYS * DAY_MS) flags.push("NEVER_SIGNED_IN");
  } else if (now.getTime() - user.lastLoginAt.getTime() > STALE_SIGN_IN_DAYS * DAY_MS) {
    flags.push("NO_RECENT_SIGN_IN");
  }
  const roles = user.roles.map((role) => ({
    code: role.code,
    name: role.name,
    expired: Boolean(role.effectiveUntil && role.effectiveUntil < now),
  }));
  if (roles.some((role) => role.expired)) flags.push("ROLE_EXPIRED");
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    privileged,
    mfaActive: user.mfaActive,
    roles,
    flags,
  };
}

/** Flagged first, then privileged, then by name. */
export function sortReviewRows(rows: AccessReviewRow[]): AccessReviewRow[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.flags.length > 0) - Number(a.flags.length > 0) ||
      Number(b.privileged) - Number(a.privileged) ||
      a.name.localeCompare(b.name),
  );
}

export function isReviewDue(lastReviewedAt: Date | null, now: Date): boolean {
  return !lastReviewedAt || now.getTime() - lastReviewedAt.getTime() >= ACCESS_REVIEW_INTERVAL_DAYS * DAY_MS;
}
