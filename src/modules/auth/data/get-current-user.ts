import { requestCache } from "@/src/lib/request-memo";

import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { isSignInAllowed } from "@/src/modules/auth/lib/account-status";
import { isBoardLinkedUser } from "@/src/modules/auth/lib/board-no-access";
import { readSessionToken } from "@/src/modules/auth/lib/session-cookie";
import { touchUserSession } from "@/src/modules/auth/services/user-sessions";

const currentUserSelect = {
  id: true,
  organizationId: true,
  employeeId: true,
  email: true,
  firstName: true,
  lastName: true,
  isActive: true,
  status: true,
  mustChangePassword: true,
  mfaGraceStartedAt: true,
  // Theme, text size and animations follow the person to every device.
  homeLayout: { select: { displayChoices: true } },
  _count: {
    select: {
      mfaFactors: { where: { status: "ACTIVE" as const } },
    },
  },
  employee: {
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
      // Profile photo version (record page v2) for the sidebar avatar.
      profilePhoto: { select: { storedFileId: true } },
    },
  },
} as const;

export type CurrentUser = NonNullable<
  Awaited<ReturnType<typeof getCurrentUser>>
>;

export type CurrentEmployeeUser = CurrentUser & {
  employeeId: string;
  employee: NonNullable<CurrentUser["employee"]>;
};

/**
 * Session row + user in one query, deduped per React request.
 *
 * Returns null when the cookie is missing/forged/expired, the session was
 * revoked (logout, password reset, suspension, "sign out everywhere"), or the
 * account status no longer allows sign-in. Each browser/device has its own
 * session, so one user can be signed in from many places at once.
 */
export const getCurrentUser = requestCache(async () => {
  const token = await readSessionToken();

  if (!token) {
    return null;
  }

  const session = await prisma.userSession.findUnique({
    where: { id: token.sessionId },
    select: {
      userId: true,
      expiresAt: true,
      revokedAt: true,
      lastSeenAt: true,
      mfaVerifiedAt: true,
      user: { select: currentUserSelect },
    },
  });

  if (
    !session ||
    session.userId !== token.userId ||
    session.revokedAt ||
    session.expiresAt.getTime() <= Date.now()
  ) {
    return null;
  }

  const user = session.user;

  // Suspended / disabled / locked / archived accounts are signed out at once,
  // not when their cookie expires.
  if (!isSignInAllowed(user)) {
    return null;
  }

  // Board members have no app access: a session made before the rule (or
  // by any other path) is treated as signed out. Read-only: the session row
  // is left alone and simply expires.
  if (isBoardLinkedUser(user)) {
    noteBoardSessionRefused(token.sessionId, user.id, user.organizationId);
    return null;
  }

  touchUserSession(token.sessionId, session.lastSeenAt);

  const { _count: counts, ...rest } = user;

  return {
    ...rest,
    /** Authenticator app confirmed for this account. */
    mfaEnrolled: counts.mfaFactors > 0,
    /** Last second-factor check in this browser session (sign-in or step-up). */
    sessionMfaVerifiedAt: session.mfaVerifiedAt,
  };
});

const boardRefusalsNoted = new Set<string>();

/**
 * One audit event per refused Board session (per server process), so the
 * log shows the block without an event on every request.
 */
function noteBoardSessionRefused(
  sessionId: string,
  userId: string,
  organizationId: string,
): void {
  if (boardRefusalsNoted.has(sessionId)) return;
  boardRefusalsNoted.add(sessionId);
  void recordAuditEvent(prisma, {
    userId,
    organizationId,
    moduleKey: "auth",
    action: "LOGIN_FAILED",
    entityType: "User",
    entityId: userId,
    description: "Session refused (Board member: no app access).",
    newValues: { outcome: "board_no_access_session" },
  }).catch(() => {
    // Best-effort; the session is refused either way.
  });
}

/** Current session id (for "this device" in session lists / sign-out-others). */
export async function getCurrentSessionId(): Promise<string | null> {
  return (await readSessionToken())?.sessionId ?? null;
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();

  if (!user?.isActive) {
    throw new Error("Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.");
  }

  return user;
}

export async function requireCurrentEmployeeUser(): Promise<CurrentEmployeeUser> {
  const user = await requireCurrentUser();

  if (user.mustChangePassword) {
    throw new Error("You must change your password before continuing.");
  }

  if (!user.employeeId || !user.employee) {
    throw new Error("Your user account is not linked to an employee record.");
  }

  return {
    ...user,
    employeeId: user.employeeId,
    employee: user.employee,
  };
}
