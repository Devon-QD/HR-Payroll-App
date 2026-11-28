import {
  requireCurrentUser,
  type CurrentUser,
} from "@/src/modules/auth/data/get-current-user";

export type AssertSessionOptions = {
  /**
   * Allow callers that must run while `mustChangePassword` is set
   * (change-password action only).
   */
  allowMustChangePassword?: boolean;
};

/**
 * Session gate for server actions / mutations.
 *
 * Prefer `requireActor(...)` when a capability is required — it calls this
 * under the hood. Use `assertSession` alone for self-service flows that only
 * need an authenticated user (notifications, own-record lifecycle).
 */
export async function assertSession(
  options: AssertSessionOptions = {},
): Promise<CurrentUser> {
  const user = await requireCurrentUser();

  if (user.mustChangePassword && !options.allowMustChangePassword) {
    throw new Error("You must change your password before continuing.");
  }

  return user;
}
