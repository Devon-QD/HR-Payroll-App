/**
 * Organisation switch: is two-step verification in force (owner, 5 Dec
 * 2026)? Off makes testing easier: no code at sign-in, no "set up an
 * authenticator" prompt or lockout, and no code before sensitive actions
 * (bank approvals, payment files, role changes). On by default; switch it
 * back on before go-live. Authenticators people already set up are kept.
 * Client-safe (no Prisma).
 */
export const MFA_SWITCH_SETTING_CODE = "security.mfa";

/** A missing setting means on; only an explicit false switches it off. */
export function parseMfaSwitch(value: unknown): { enabled: boolean } {
  if (value && typeof value === "object" && !Array.isArray(value) && (value as { enabled?: unknown }).enabled === false) {
    return { enabled: false };
  }
  return { enabled: true };
}

/** What the switch covers (shown on the settings page). */
export const MFA_SWITCH_COVERS = [
  "The code from an authenticator app at sign-in",
  "The prompt to set up an authenticator, and the lockout after 7 days without one",
  "The code before bank detail approvals, payment and bank file downloads, pay run and payment approvals, and role or access changes",
] as const;
