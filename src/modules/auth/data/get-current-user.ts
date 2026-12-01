import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { isSignInAllowed } from "@/src/modules/auth/lib/account-status";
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
export const getCurrentUser = cache(async () => {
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

/** Current session id (for "this device" in session lists / sign-out-others). */
export async function getCurrentSessionId(): Promise<string | null> {
  return (await readSessionToken())?.sessionId ?? null;
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();

  if (!user?.isActive) {
    throw new Error("An active user account is required.");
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
