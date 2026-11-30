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

export type LoginFormState = {
  status: "idle" | "error";
  message: string;
  /** Email from the failed attempt so the field can be restored. Never a password. */
  email?: string;
};

function loginError(message: string, email: string): LoginFormState {
  return { status: "error", message, email };
}

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function recordAuthAuditEvent(input: {
  formData?: FormData;
  userId?: string | null;
  organizationId?: string | null;
  action: "LOGIN" | "LOGIN_FAILED" | "LOGOUT";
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

const GENERIC_SIGN_IN_ERROR = "Invalid email or password.";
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
    return loginError("Enter your email and password.", email);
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

  await prisma.user.update({
    where: {
      id: user.id,
    },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      status: UserAccountStatus.ACTIVE,
    },
  });
  await clearRateLimit(emailKey);

  // Each sign-in is its own session row — signing in on another device or
  // browser never signs the user out elsewhere.
  const session = await createUserSession({
    userId: user.id,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
  });

  await setSessionCookie({
    sessionId: session.sessionId,
    userId: user.id,
    expiresAt: session.expiresAt,
    mustChangePassword: user.mustChangePassword,
  });

  await recordAuthAuditEvent({
    formData,
    userId: user.id,
    organizationId: user.organizationId,
    action: "LOGIN",
    description: `Signed in as ${email}.`,
    email,
    outcome: "success",
  });

  let safeNext = nextPath;

  // Default landing for self-service-only employees is /me, not the ops dashboard.
  if (safeNext === "/") {
    const assignments = await prisma.userRole.findMany({
      where: {
        userId: user.id,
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

    if (
      isEmployeeOnlyAccess(
        collectRoleCodes(grants),
        aggregatePermissionsFromRoles(grants),
      )
    ) {
      safeNext = "/me";
    }
  }

  if (user.mustChangePassword) {
    redirect(`/account/change-password?next=${encodeURIComponent(safeNext)}`);
  }

  redirect(safeNext);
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
