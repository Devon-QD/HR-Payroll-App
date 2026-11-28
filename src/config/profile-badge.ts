/**
 * Profile badge (AppHeader) — role → bold frost color.
 *
 * Seeded Role.code values (see prisma/seed-access-roles.ts + BOARD).
 * Multi-role users take the highest priority match below.
 *
 * Fills are saturated mid-tones (≈ Tailwind 500) mixed translucent
 * (~84% light / ~62% dark) with blur + soft border — not neon/glow.
 *
 * | Role code                 | Hue (hex seed) |
 * | ------------------------- | -------------- |
 * | SYSTEM_ADMINISTRATOR      | teal #0d9488   |
 * | HR_PAYROLL_ADMINISTRATOR  | indigo #6366f1 |
 * | HR_ADMINISTRATOR          | blue #3b82f6   |
 * | PAYROLL_OFFICER           | emerald #10b981|
 * | BANK_EXPORT_OFFICER       | amber #f59e0b  |
 * | PAYROLL_CLERK             | green #22c55e  |
 * | HR_LEAVE_OFFICER          | rose #f43f5e   |
 * | HR_CLERK                  | sky #0ea5e9    |
 * | LEAVE_APPROVER            | pink #ec4899   |
 * | BOARD                     | violet #8b5cf6 |
 * | EMPLOYEE                  | purple #a855f7 |
 * | (unknown / signed out)    | teal #0d9488   |
 *
 * CSS: `components/ui/nx-profile-badge.css`. Related square chips/counts:
 * `components/ui/nx-icon-badge.css` (`.nx-icon-badge`, `.nx-count-badge`).
 */

/** Highest privilege first — first match wins. */
export const PROFILE_BADGE_ROLE_PRIORITY = [
  "SYSTEM_ADMINISTRATOR",
  "HR_PAYROLL_ADMINISTRATOR",
  "HR_ADMINISTRATOR",
  "PAYROLL_OFFICER",
  "BANK_EXPORT_OFFICER",
  "PAYROLL_CLERK",
  "HR_LEAVE_OFFICER",
  "HR_CLERK",
  "LEAVE_APPROVER",
  "BOARD",
  "EMPLOYEE",
] as const;

export type ProfileBadgeRoleCode =
  (typeof PROFILE_BADGE_ROLE_PRIORITY)[number];

export const PROFILE_BADGE_DEFAULT_ROLE = "DEFAULT" as const;

export type ProfileBadgeResolvedRole =
  | ProfileBadgeRoleCode
  | typeof PROFILE_BADGE_DEFAULT_ROLE;

/**
 * Pick the primary badge role from session roleCodes.
 * Unknown / custom-only grants fall back to DEFAULT (primary teal).
 */
export function resolveProfileBadgeRole(
  roleCodes: readonly string[] | null | undefined,
): ProfileBadgeResolvedRole {
  if (!roleCodes?.length) {
    return PROFILE_BADGE_DEFAULT_ROLE;
  }

  for (const code of PROFILE_BADGE_ROLE_PRIORITY) {
    if (roleCodes.includes(code)) {
      return code;
    }
  }

  return PROFILE_BADGE_DEFAULT_ROLE;
}
