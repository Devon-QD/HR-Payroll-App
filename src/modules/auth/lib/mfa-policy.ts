/**
 * Who must use two-step verification, and how fresh a verification must be
 * for sensitive actions (owner decision, roadmap §2.3).
 *
 * Required: super admin, admin, HR, payroll / accounts, finance manager,
 * auditor. Optional for everyone else (employees, plain leave approvers).
 * Requirement follows effective permissions as well as role codes, so a
 * custom role carrying payroll / identity / audit powers is covered too.
 */

export const STEP_UP_MAX_AGE_MS = 15 * 60 * 1000;
export const DEFAULT_MFA_ENROLMENT_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Role codes that always require MFA (seeded + planned catalogue §2.4). */
export const MFA_REQUIRED_ROLE_CODES = [
  "SYSTEM_ADMINISTRATOR",
  "SYSTEM_ADMINISTRATOR_CUSTOM",
  "HR_PAYROLL_ADMINISTRATOR",
  "HR_ADMINISTRATOR",
  "HR_CLERK",
  "HR_LEAVE_OFFICER",
  "PAYROLL_CLERK",
  "PAYROLL_OFFICER",
  "BANK_EXPORT_OFFICER",
  "ACCOUNTS_OFFICER",
  "FINANCE_MANAGER",
  "AUDITOR",
  // Role catalogue §2.4 templates (§2.3: admin, HR, payroll / accounts).
  "SUPER_ADMINISTRATOR",
  "ADMINISTRATOR",
  "HR_OFFICER",
  "INTAKE_CLERK",
  "PAYROLL_ACCOUNTS_OFFICER",
] as const;

const MFA_REQUIRED_ROLE_SET = new Set<string>(MFA_REQUIRED_ROLE_CODES);

const PRIVILEGED_PERMISSION_PREFIXES = [
  "payroll.",
  "identity.",
  "administration.",
  "audit.",
] as const;

const PRIVILEGED_PERMISSION_CODES = new Set<string>([
  "people.manage",
  "contracts.manage",
  "leave.manage",
  "governance.manage",
  "governance.authority.manage",
  "governance.workflow.publish",
]);

export function isPrivilegedPermission(code: string): boolean {
  return (
    PRIVILEGED_PERMISSION_CODES.has(code) ||
    PRIVILEGED_PERMISSION_PREFIXES.some((prefix) => code.startsWith(prefix))
  );
}

export function isMfaRequiredFor(input: {
  roleCodes: readonly string[];
  permissions: readonly string[];
}): boolean {
  return (
    input.roleCodes.some((code) => MFA_REQUIRED_ROLE_SET.has(code)) ||
    input.permissions.some(isPrivilegedPermission)
  );
}

export function resolveMfaEnrolmentGraceDays(
  raw: string | undefined = process.env.MFA_ENROLMENT_GRACE_DAYS,
): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 90
    ? parsed
    : DEFAULT_MFA_ENROLMENT_GRACE_DAYS;
}

export type MfaEnrolmentStatus =
  /** Not required, or enrolled. */
  | "satisfied"
  /** Required, not enrolled, still inside the grace period (prompted). */
  | "grace"
  /** Required, not enrolled, grace over: privileged access is withheld. */
  | "blocked";

export function resolveMfaEnrolmentStatus(input: {
  required: boolean;
  enrolled: boolean;
  graceStartedAt: Date | null;
  graceDays?: number;
  now?: Date;
}): MfaEnrolmentStatus {
  if (!input.required || input.enrolled) {
    return "satisfied";
  }

  // Grace starts at the first sign-in that prompts enrolment.
  if (!input.graceStartedAt) {
    return "grace";
  }

  const graceMs = (input.graceDays ?? resolveMfaEnrolmentGraceDays()) * DAY_MS;
  const now = (input.now ?? new Date()).getTime();

  return now - input.graceStartedAt.getTime() < graceMs ? "grace" : "blocked";
}

export function mfaGraceEndsAt(
  graceStartedAt: Date | null,
  graceDays = resolveMfaEnrolmentGraceDays(),
): Date | null {
  return graceStartedAt
    ? new Date(graceStartedAt.getTime() + graceDays * DAY_MS)
    : null;
}

/** Step-up freshness: a second-factor check within the last 15 minutes. */
export function isStepUpFresh(
  mfaVerifiedAt: Date | null | undefined,
  now: Date = new Date(),
  maxAgeMs: number = STEP_UP_MAX_AGE_MS,
): boolean {
  if (!mfaVerifiedAt) {
    return false;
  }

  const age = now.getTime() - mfaVerifiedAt.getTime();
  return age >= 0 && age <= maxAgeMs;
}
