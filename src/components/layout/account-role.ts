import {
  PROFILE_BADGE_DEFAULT_ROLE,
  resolveProfileBadgeRole,
} from "@/src/config/profile-badge";

/** "SUPER_ADMINISTRATOR" → "Super Administrator"; "HR_CLERK" → "HR Clerk". */
export function accountRoleLabel(code: string): string {
  // Kept its code when Supervisor and Department Head became one role.
  if (code === "SUPERVISOR") return "Manager";
  return code
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => (word === "hr" ? "HR" : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/** The role shown on the card: the badge role, else the first role held. */
export function accountRoleCode(roleCodes: readonly string[] | null | undefined): string | null {
  const badge = resolveProfileBadgeRole(roleCodes);
  if (badge !== PROFILE_BADGE_DEFAULT_ROLE) return badge;
  return roleCodes?.find((code) => code.trim()) ?? null;
}
