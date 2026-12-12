"use server";

import { redirect } from "next/navigation";

import { UserAccountStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import {
  burnPasswordCheckTime,
  verifyPasswordAsync,
} from "@/src/modules/auth/lib/password";
import { isSignInAllowed } from "@/src/modules/auth/lib/account-status";
import { isBoardLinkedUser } from "@/src/modules/auth/lib/board-no-access";
import { BOARD_NO_ACCESS_MESSAGE } from "@/src/modules/hr/lib/staff-only";
import { getCurrentSessionId } from "@/src/modules/auth/data/get-current-user";
import {
  clearRateLimit,
  isRateLimited,
  LOGIN_EMAIL_RULE,
  LOGIN_IP_RULE,
  recordRateLimitHit,
} from "@/src/modules/auth/services/auth-rate-limit";
import {
  createUserSession,
  revokeUserSession,
} from "@/src/modules/auth/services/user-sessions";
import { safeRedirectPath } from "@/src/lib/safe-redirect";
import {
  aggregatePermissionsFromRoles,
  collectRoleCodes,
  isEmployeeOnlyAccess,
} from "@/src/modules/auth/lib/role-capabilities";
import {
  clearSessionCookie,
  readSessionUserId,
  setSessionCookie,
} from "@/src/modules/auth/lib/session-cookie";
import {
  clearMfaChallengeCookie,
  readMfaChallenge,
  setMfaChallengeCookie,
} from "@/src/modules/auth/lib/mfa-challenge-cookie";
import { isMfaRequiredFor } from "@/src/modules/auth/lib/mfa-policy";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import {
  getActiveMfaFactor,
  startMfaGraceIfUnset,
  verifySecondFactor,
} from "@/src/modules/auth/services/user-mfa";

export type LoginFormState = {
  status: "idle" | "error";
  message: string;
  /** Email from the failed attempt so the field can be restored. Never a password. */
  email?: string;
  /**
   * Set only when that field is actually empty. A wrong password uses the
   * same message as an unknown email, so neither field is marked invalid.
   */
  field?: "email" | "password";
};

function loginError(message: string, email: string, field?: "email" | "password"): LoginFormState {
  return { status: "error", message, email, field };
}

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function recordAuthAuditEvent(input: {
  formData?: FormData;
  userId?: string | null;
  organizationId?: string | null;
  action: "LOGIN" | "LOGIN_FAILED" | "LOGOUT" | "LOGIN_MFA_CHALLENGE";
  description: string;
  email?: string | null;
  outcome?: string | null;
}): Promise<void> {
  try {
    const metadata = await getAuditRequestMetadata(input.formData);
    await recordAuditEvent(prisma, {
      userId: input.userId ?? null,
      organizationId: input.organizationId ?? null,
      moduleKey: "auth",
      action: input.action,
      entityType: "User",
      entityId: input.userId ?? null,
      description: input.description,
      newValues: {
        ...(input.email ? { email: input.email } : {}),
        ...(input.outcome ? { outcome: input.outcome } : {}),
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    });
  } catch (error) {
    console.error("Auth audit event failed:", error);
  }
}

const GENERIC_SIGN_IN_ERROR = "Invalid email, user name or password.";
const LOCKOUT_MINUTES = 15;
const LOCKOUT_THRESHOLD = 5;

export async function login(
  _previousState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const email = textValue(formData, "email").toLowerCase();
  const password = textValue(formData, "password");
  const nextPath = safeRedirectPath(textValue(formData, "next"));

  if (!email || !password) {
    await recordAuthAuditEvent({
      formData,
      action: "LOGIN_FAILED",
      description: "Sign-in attempt missing email or password.",
      email: email || null,
      outcome: "missing_credentials",
    });
    return loginError(
      "Enter your email or user name and password.",
      email,
      email ? "password" : "email",
    );
  }

  const metadata = await getAuditRequestMetadata(formData);
  const ipKey = `login:ip:${metadata.ipAddress ?? "unknown"}`;
  const emailKey = `login:email:${email}`;

  if (
    await isRateLimited([
      { key: ipKey, rule: LOGIN_IP_RULE },
      { key: emailKey, rule: LOGIN_EMAIL_RULE },
    ])
  ) {
    await recordAuthAuditEvent({
      formData,
      action: "LOGIN_FAILED",
      description: `Sign-in throttled for ${email}.`,
      email,
      outcome: "rate_limited",
    });
    return loginError(
      "Too many sign-in attempts. Wait a few minutes and try again.",
      email,
    );
  }

  let user;
  try {
    user = await prisma.user.findUnique({
      where: {
        email,
      },
      select: {
        id: true,
        email: true,
        organizationId: true,
        isActive: true,
        status: true,
        passwordHash: true,
        lockedUntil: true,
        failedLoginAttempts: true,
        mustChangePassword: true,
        employee: { select: { workforceCategory: true } },
      },
    });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    console.error("Login database lookup failed:", error);
    await recordAuthAuditEvent({
      formData,
      action: "LOGIN_FAILED",
      description: `Failed sign-in for ${email} (database unavailable).`,
      email,
      outcome: "database_unavailable",
    });
    return loginError(
      code === "ECONNREFUSED" || code === "P1001"
        ? "Cannot reach the database. Start Postgres and try again."
        : "Sign-in is temporarily unavailable. Try again in a moment.",
      email,
    );
  }

  const recordFailure = async () => {
    await Promise.all([
      recordRateLimitHit(ipKey, LOGIN_IP_RULE),
      recordRateLimitHit(emailKey, LOGIN_EMAIL_RULE),
    ]);
  };

  if (!user || !user.passwordHash) {
    // Spend the same scrypt time as a real check so timing does not reveal
    // whether the email exists.
    await burnPasswordCheckTime(password);
    await recordFailure();
    await recordAuthAuditEvent({
      formData,
      userId: user?.id ?? null,
      organizationId: user?.organizationId ?? null,
      action: "LOGIN_FAILED",
      description: `Failed sign-in for ${email} (unknown user or no password set).`,
      email,
      outcome: "invalid_credentials",
    });
    return loginError(GENERIC_SIGN_IN_ERROR, email);
  }

  const valid = await verifyPasswordAsync(password, user.passwordHash);

  if (!valid) {
    await recordFailure();

    // Atomic increment: parallel guesses must not all read the same count
    // and slip past the lockout.
    const { failedLoginAttempts } = await prisma.user.update({
      where: {
        id: user.id,
      },
      data: {
        failedLoginAttempts: { increment: 1 },
      },
      select: { failedLoginAttempts: true },
    });
    const lockAccount = failedLoginAttempts >= LOCKOUT_THRESHOLD;

    if (lockAccount) {
      await prisma.user.update({
        where: {
          id: user.id,
        },
        data: {
          lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
          // Next window starts fresh once the lock expires.
          failedLoginAttempts: 0,
        },
      });
    }

    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: lockAccount
        ? `Failed sign-in for ${email} (invalid password; account locked).`
        : `Failed sign-in for ${email} (invalid password).`,
      email,
      outcome: lockAccount ? "invalid_password_locked" : "invalid_password",
    });

    // Same message as an unknown email: don't confirm the account exists.
    return loginError(GENERIC_SIGN_IN_ERROR, email);
  }

  // Lock / status messages are shown only after the correct password, so
  // they reveal nothing to someone guessing.
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: `Failed sign-in for ${email} (account locked).`,
      email,
      outcome: "locked",
    });
    return loginError(
      `This account is temporarily locked after too many attempts. Try again in ${LOCKOUT_MINUTES} minutes.`,
      email,
    );
  }

  if (!isSignInAllowed(user)) {
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: `Failed sign-in for ${email} (account not allowed).`,
      email,
      outcome: "not_allowed",
    });
    return loginError(
      "This account is not allowed to sign in. Contact your administrator.",
      email,
    );
  }

  // Board members are payroll-only and have no app access (owner decision,
  // 2 Dec 2026). Told only after the correct password, like the status
  // messages above. The account itself is left as it is.
  if (isBoardLinkedUser(user)) {
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: `Sign-in refused for ${email} (Board member: no app access).`,
      email,
      outcome: "board_no_access",
    });
    return loginError(BOARD_NO_ACCESS_MESSAGE, email);
  }

  await prisma.user.update({
    where: {
      id: user.id,
    },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });
  await clearRateLimit(emailKey);

  // Enrolled accounts: no session yet — the password only earns a 5-minute
  // second-factor challenge. Skipped while the organisation has two-step
  // verification switched off (Settings → Two-step verification).
  const mfaEnforced = await isMfaEnforced(user.organizationId);
  if (mfaEnforced && (await getActiveMfaFactor(user.id))) {
    await setMfaChallengeCookie({ userId: user.id, next: nextPath });
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_MFA_CHALLENGE",
      description: `Password accepted for ${email}; awaiting second factor.`,
      email,
      outcome: "mfa_challenge",
    });
    redirect("/login/mfa");
  }

  return completeSignIn({
    formData,
    user,
    nextPath,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    mfaVerifiedAt: null,
    mfaEnrolled: false,
    method: "password",
  });
}

async function loadEffectiveGrants(userId: string) {
  const assignments = await prisma.userRole.findMany({
    where: {
      userId,
      ...effectiveUserRoleWhere(),
      role: {
        isActive: true,
      },
    },
    select: {
      role: {
        select: {
          code: true,
          permissions: {
            select: {
              permission: {
                select: {
                  code: true,
                  isActive: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const grants = assignments.map((item) => ({
    roleCode: item.role.code,
    permissionCodes: item.role.permissions
      .filter((entry) => entry.permission.isActive)
      .map((entry) => entry.permission.code),
  }));

  return {
    roleCodes: collectRoleCodes(grants),
    permissions: aggregatePermissionsFromRoles(grants),
  };
}

/**
 * Shared tail of a successful sign-in (password-only, or password + second
 * factor): create the session, set the cookie, audit, pick the landing page.
 * Always ends in `redirect`.
 */
async function completeSignIn(input: {
  formData: FormData;
  user: {
    id: string;
    email: string;
    organizationId: string;
    mustChangePassword: boolean;
  };
  nextPath: string;
  ipAddress: string | null;
  userAgent: string | null;
  mfaVerifiedAt: Date | null;
  mfaEnrolled: boolean;
  method: "password" | "totp" | "recovery_code";
}): Promise<never> {
  const { user } = input;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      lastLoginAt: new Date(),
      status: UserAccountStatus.ACTIVE,
    },
  });

  // Each sign-in is its own session row — signing in on another device or
  // browser never signs the user out elsewhere.
  const session = await createUserSession({
    userId: user.id,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    mfaVerifiedAt: input.mfaVerifiedAt,
  });

  await setSessionCookie({
    sessionId: session.sessionId,
    userId: user.id,
    expiresAt: session.expiresAt,
    mustChangePassword: user.mustChangePassword,
  });

  await recordAuthAuditEvent({
    formData: input.formData,
    userId: user.id,
    organizationId: user.organizationId,
    action: "LOGIN",
    description:
      input.method === "password"
        ? `Signed in as ${user.email}.`
        : `Signed in as ${user.email} with two-step verification (${input.method === "totp" ? "authenticator code" : "recovery code"}).`,
    email: user.email,
    outcome: input.method === "password" ? "success" : `success_${input.method}`,
  });

  const grants = await loadEffectiveGrants(user.id);
  let safeNext = input.nextPath;

  // Default landing for self-service-only employees is /me, not the ops dashboard.
  if (
    safeNext === "/" &&
    isEmployeeOnlyAccess(grants.roleCodes, grants.permissions)
  ) {
    safeNext = "/me";
  }

  // Roles that require MFA but no authenticator yet: prompt at every
  // sign-in; the grace clock starts at the first prompt.
  if (
    !input.mfaEnrolled &&
    isMfaRequiredFor(grants) &&
    (await isMfaEnforced(user.organizationId))
  ) {
    await startMfaGraceIfUnset(user.id);
    safeNext = `/account/security?prompt=1&next=${encodeURIComponent(safeNext)}`;
  }

  if (user.mustChangePassword) {
    redirect(`/account/change-password?next=${encodeURIComponent(safeNext)}`);
  }

  redirect(safeNext);
}

export type LoginMfaFormState = {
  status: "idle" | "error";
  message: string;
  /** The challenge expired — the form should send the user back to sign in. */
  expired?: boolean;
};

/**
 * Second sign-in step: authenticator code or recovery code. Authority is the
 * signed, 5-minute challenge cookie set after a correct password.
 */
export async function verifyLoginMfa(
  _previousState: LoginMfaFormState,
  formData: FormData,
): Promise<LoginMfaFormState> {
  const challenge = await readMfaChallenge();

  if (!challenge) {
    return {
      status: "error",
      expired: true,
      message: "Your sign-in timed out. Enter your email and password again.",
    };
  }

  const code = textValue(formData, "code");

  if (!code) {
    return {
      status: "error",
      message: "Enter the code from your authenticator app.",
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: challenge.userId },
    select: {
      id: true,
      email: true,
      organizationId: true,
      isActive: true,
      status: true,
      lockedUntil: true,
      mustChangePassword: true,
      employee: { select: { workforceCategory: true } },
    },
  });

  if (user && isBoardLinkedUser(user)) {
    await clearMfaChallengeCookie();
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: `Sign-in refused for ${user.email} (Board member: no app access).`,
      email: user.email,
      outcome: "board_no_access",
    });
    return { status: "error", expired: true, message: BOARD_NO_ACCESS_MESSAGE };
  }

  if (
    !user ||
    !isSignInAllowed(user) ||
    (user.lockedUntil && user.lockedUntil.getTime() > Date.now())
  ) {
    await clearMfaChallengeCookie();
    return {
      status: "error",
      expired: true,
      message:
        "This account is not allowed to sign in. Contact your administrator.",
    };
  }

  const result = await verifySecondFactor({ userId: user.id, code });

  if (!result.ok) {
    await recordAuthAuditEvent({
      formData,
      userId: user.id,
      organizationId: user.organizationId,
      action: "LOGIN_FAILED",
      description: `Failed second factor for ${user.email} (${result.reason}).`,
      email: user.email,
      outcome: `mfa_${result.reason}`,
    });
    return { status: "error", message: result.message };
  }

  await clearMfaChallengeCookie();
  const metadata = await getAuditRequestMetadata(formData);

  return completeSignIn({
    formData,
    user,
    nextPath: safeRedirectPath(challenge.next),
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    mfaVerifiedAt: new Date(),
    mfaEnrolled: true,
    method: result.method,
  });
}

/** Signs out this browser only; the user's other devices stay signed in. */
export async function logout() {
  const sessionUserId = await readSessionUserId();
  const sessionId = await getCurrentSessionId();
  let email: string | null = null;
  let organizationId: string | null = null;

  if (sessionUserId) {
    const user = await prisma.user.findUnique({
      where: { id: sessionUserId },
      select: { email: true, organizationId: true },
    });
    email = user?.email ?? null;
    organizationId = user?.organizationId ?? null;
  }

  if (sessionId) {
    await revokeUserSession(sessionId, "logout").catch(() => undefined);
  }

  await clearSessionCookie();

  await recordAuthAuditEvent({
    userId: sessionUserId,
    organizationId,
    action: "LOGOUT",
    description: email ? `Signed out (${email}).` : "Signed out.",
    email,
    outcome: "success",
  });

  redirect("/login");
}
