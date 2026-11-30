"use server";

import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { getCurrentSessionId } from "@/src/modules/auth/data/get-current-user";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";

/**
 * Keep this browser signed in and end the user's sessions everywhere else
 * (other browsers, phones, shared PCs). Multiple simultaneous sign-ins are
 * normal; this is the escape hatch when one of them shouldn't be there.
 */
export async function signOutOtherSessions(): Promise<{
  ok: boolean;
  message: string;
}> {
  const user = await assertSession();
  const sessionId = await getCurrentSessionId();
  const count = await revokeAllUserSessions(user.id, "logout_all", {
    exceptSessionId: sessionId,
  });

  return {
    ok: true,
    message:
      count === 0
        ? "You're not signed in anywhere else."
        : `Signed out of ${count} other session${count === 1 ? "" : "s"}.`,
  };
}
