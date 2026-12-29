/**
 * Recognized session / capability gates for `"use server"` action modules.
 * The vitest audit in `server-action-auth-audit.test.ts` fails CI when an
 * action file exports handlers without referencing one of these helpers
 * (unless the file is allowlisted below).
 */
export const SERVER_ACTION_AUTH_HELPERS = [
  "requireActor",
  "requireCapability",
  "assertSession",
  "requireCurrentUser",
  "requireCurrentEmployeeUser",
  // Asset actions: requireCapability() first, then the scoped asset check.
  "requireAssetActor",
  // A list of new assets: no access means signed out, then canSubmitAssetDrafts().
  "getAssetAccess",
  // Registry and numbering actions: resolves the session user and their
  // registry.* permissions; returns null (the action refuses) without one.
  "getRegistryViewer",
  // Inventory actions: the session user must hold the inventory.* permission named.
  "requireInventoryActor",
  "requireStockActor",
] as const;

/**
 * Action modules that intentionally omit session helpers.
 * Keep this list tiny — login must work without a session; logout clears one.
 */
export const SERVER_ACTION_AUTH_ALLOWLIST = [
  "src/modules/auth/actions/login.ts",
  // Forgot-password / set-password-from-link: authority is the link token.
  "src/modules/auth/actions/password-links.ts",
] as const;
