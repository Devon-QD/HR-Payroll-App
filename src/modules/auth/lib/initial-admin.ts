/**
 * First sign-in of a brand-new install (owner's decision, 2026-12-13): the
 * same well-known user name and password on every new install. It is only used
 * when the database has no user accounts, and must be changed at first sign-in.
 * INITIAL_ADMIN_PASSWORD (12+ characters) replaces the default password.
 */
export const DEFAULT_ADMIN_LOGIN = "administrator";
export const DEFAULT_ADMIN_PASSWORD = "Password123456";
export const INITIAL_ADMIN_PASSWORD_MIN_LENGTH = 12;

export type InitialAdminPassword = { password: string; source: "default" | "environment"; warning: string | null };

export function resolveInitialAdminPassword(configured: string | undefined): InitialAdminPassword {
  const provided = configured?.trim() ?? "";
  if (provided.length >= INITIAL_ADMIN_PASSWORD_MIN_LENGTH) {
    return { password: provided, source: "environment", warning: null };
  }
  return {
    password: DEFAULT_ADMIN_PASSWORD,
    source: "default",
    warning:
      provided.length > 0
        ? `INITIAL_ADMIN_PASSWORD is shorter than ${INITIAL_ADMIN_PASSWORD_MIN_LENGTH} characters; using the default password instead.`
        : null,
  };
}
