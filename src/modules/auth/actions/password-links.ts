"use server";

import { redirect } from "next/navigation";

import {
  UserAccountStatus,
  UserAuthTokenPurpose,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getLoginBranding } from "@/src/modules/admin/data/get-application-chrome";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { isSignInAllowed } from "@/src/modules/auth/lib/account-status";
import { setMfaChallengeCookie } from "@/src/modules/auth/lib/mfa-challenge-cookie";
import {
  hashPasswordAsync,
  validateNewPassword,
} from "@/src/modules/auth/lib/password";
import { setSessionCookie } from "@/src/modules/auth/lib/session-cookie";
import {
  isRateLimited,
  recordRateLimitHit,
  RESET_EMAIL_RULE,
  RESET_IP_RULE,
} from "@/src/modules/auth/services/auth-rate-limit";
import {
  consumeAuthToken,
  issueAuthToken,
  sendAccountLinkEmail,
} from "@/src/modules/auth/services/auth-tokens";
import { getActiveMfaFactor } from "@/src/modules/auth/services/user-mfa";
import {
  createUserSession,
  revokeAllUserSessions,
} from "@/src/modules/auth/services/user-sessions";

/*
 * Public (no-session) actions: forgot-password and set-password-from-link.
 * Allowlisted in server-action-auth-policy.ts — every input is untrusted and
 * the only authority is possession of an unexpired single-use link token.
 */

export type PasswordLinkFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

const RESET_REQUEST_ACK =
  "If an account exists for that email, a reset link is on its way. Check your inbox (and spam) in a few minutes.";

export async function requestPasswordReset(
  _previousState: PasswordLinkFormState,
  formData: FormData,
): Promise<PasswordLinkFormState> {
  const email = textValue(formData, "email").trim().toLowerCase();

  if (!email || !email.includes("@")) {
    return {
      status: "error",
      message: "Enter the email you sign in with.",
      fieldErrors: { email: "Enter a valid email." },
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const ipKey = `reset:ip:${metadata.ipAddress ?? "unknown"}`;
  const emailKey = `reset:email:${email}`;

  // Same answer whether or not the email exists, and whether or not we are
  // throttling — nothing here reveals which accounts are real.
  if (
    await isRateLimited([
      { key: ipKey, rule: RESET_IP_RULE },
      { key: emailKey, rule: RESET_EMAIL_RULE },
    ])
  ) {
    return { status: "success", message: RESET_REQUEST_ACK };
  }

  await Promise.all([
    recordRateLimitHit(ipKey, RESET_IP_RULE),
    recordRateLimitHit(emailKey, RESET_EMAIL_RULE),
  ]);

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        organizationId: true,
        isActive: true,
        status: true,
      },
    });

    if (user && isSignInAllowed(user)) {
      const purpose =
        user.status === UserAccountStatus.INVITED
          ? UserAuthTokenPurpose.INVITE
          : UserAuthTokenPurpose.PASSWORD_RESET;
      const { rawToken } = await issueAuthToken({ userId: user.id, purpose });
      const branding = await getLoginBranding().catch(() => null);

      await sendAccountLinkEmail({
        userId: user.id,
        email: user.email,
        firstName: user.firstName,
        purpose,
        rawToken,
        brandName: branding?.organizationName,
      });

      await recordAuditEvent(prisma, {
        userId: user.id,
        organizationId: user.organizationId,
        moduleKey: "auth",
        action: "PASSWORD_RESET_REQUESTED",
        entityType: "User",
        entityId: user.id,
        description: `Password reset link requested for ${user.email}.`,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      });
    }
  } catch (error) {
    console.error("Password reset request failed:", error);
  }

  return { status: "success", message: RESET_REQUEST_ACK };
}

export async function completePasswordLink(
  _previousState: PasswordLinkFormState,
  formData: FormData,
): Promise<PasswordLinkFormState> {
  const rawToken = textValue(formData, "token");
  const newPassword = textValue(formData, "newPassword");
  const confirmPassword = textValue(formData, "confirmPassword");
  const email = textValue(formData, "email");

  const fieldErrors: Record<string, string> = {};
  const policyError = validateNewPassword(newPassword, { email });

  if (policyError) {
    fieldErrors.newPassword = policyError;
  }

  if (newPassword !== confirmPassword) {
    fieldErrors.confirmPassword = "Passwords do not match.";
  }

  if (!rawToken) {
    return {
      status: "error",
      message: "This link is invalid. Request a new one.",
    };
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const passwordHash = await hashPasswordAsync(newPassword);
  const metadata = await getAuditRequestMetadata(formData);

  const outcome = await prisma.$transaction(async (transaction) => {
    const consumed = await consumeAuthToken(rawToken, transaction);

    if (!consumed) {
      return null;
    }

    const user = await transaction.user.findUnique({
      where: { id: consumed.userId },
      select: {
        id: true,
        email: true,
        organizationId: true,
        isActive: true,
        status: true,
      },
    });

    if (!user || !isSignInAllowed(user)) {
      return null;
    }

    await transaction.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        emailVerifiedAt: new Date(),
        status: UserAccountStatus.ACTIVE,
        version: { increment: 1 },
      },
    });

    await revokeAllUserSessions(user.id, "password_reset", {
      db: transaction,
    });

    await recordAuditEvent(transaction, {
      userId: user.id,
      organizationId: user.organizationId,
      moduleKey: "auth",
      action:
        consumed.purpose === UserAuthTokenPurpose.INVITE
          ? "ACCOUNT_ACTIVATED"
          : "PASSWORD_RESET",
      entityType: "User",
      entityId: user.id,
      description:
        consumed.purpose === UserAuthTokenPurpose.INVITE
          ? `Account activated for ${user.email}.`
          : `Password reset via emailed link for ${user.email}.`,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    });

    return user;
  });

  if (!outcome) {
    return {
      status: "error",
      message:
        "This link has expired or was already used. Request a new one from the sign-in page.",
    };
  }

  // The link stands in for the password only. Someone with an authenticator
  // still gives a code, as at any other sign-in.
  if (
    (await isMfaEnforced(outcome.organizationId)) &&
    (await getActiveMfaFactor(outcome.id))
  ) {
    await setMfaChallengeCookie({ userId: outcome.id, next: "/" });
    redirect("/login/mfa");
  }

  const session = await createUserSession({
    userId: outcome.id,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
  });

  await setSessionCookie({
    sessionId: session.sessionId,
    userId: outcome.id,
    expiresAt: session.expiresAt,
  });

  redirect("/");
}
