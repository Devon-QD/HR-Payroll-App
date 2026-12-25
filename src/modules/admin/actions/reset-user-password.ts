"use server";

import { revalidatePath } from "next/cache";

import {
  NotificationSeverity,
  UserAccountStatus,
  UserAuthTokenPurpose,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  hashPasswordAsync,
  validateNewPassword,
} from "@/src/modules/auth/lib/password";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { assertCanManageUserAccount } from "@/src/modules/admin/lib/privilege-ceiling";
import {
  issueAuthToken,
  sendAccountLinkEmail,
} from "@/src/modules/auth/services/auth-tokens";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type ResetUserPasswordFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function resetUserPassword(
  _previousState: ResetUserPasswordFormState,
  formData: FormData,
): Promise<ResetUserPasswordFormState> {
  const actor = await requireActor(
    "administration.manage",
    "identity.user.update",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const userId = textValue(formData, "userId").trim();
  const newPassword = textValue(formData, "newPassword");
  const confirmPassword = textValue(formData, "confirmPassword");
  // Always: a password someone else typed is never the one they keep.
  const mustChangePassword = true;

  const fieldErrors: Record<string, string> = {};

  if (!userId) {
    fieldErrors.userId = "Something went wrong opening this user. Refresh the page and try again.";
  }

  if (userId && userId === actor.actor.userId) {
    return {
      status: "error",
      message:
        "Use Change password in your account menu to update your own password.",
    };
  }

  const policyError = validateNewPassword(newPassword);

  if (policyError) {
    fieldErrors.newPassword = policyError;
  }

  if (newPassword !== confirmPassword) {
    fieldErrors.confirmPassword = "New password and confirmation do not match.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const target = await prisma.user.findFirst({
    where: {
      id: userId,
      organizationId: await requireSessionOrganizationId(),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      mustChangePassword: true,
    },
  });

  if (!target) {
    return {
      status: "error",
      message: "We couldn't find this user. Their account may have been deleted — refresh the page.",
    };
  }

  const ceiling = await assertCanManageUserAccount(actor.actor, target.id);

  if (ceiling) {
    return {
      status: "error",
      message: ceiling,
    };
  }

  const stepUp = await requireRecentMfa({
    next: `/administration/access/users/${target.id}`,
  });
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const passwordHash = await hashPasswordAsync(newPassword);

  const { ipAddress, userAgent, clientHostName } =
    await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: {
        id: target.id,
      },
      data: {
        passwordHash,
        mustChangePassword,
        failedLoginAttempts: 0,
        lockedUntil: null,
        version: {
          increment: 1,
        },
      },
    });

    // A reset ends every existing session for that user.
    await revokeAllUserSessions(target.id, "password_reset", {
      db: transaction,
    });

    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "identity",
        action: "UPDATE",
        entityType: "User",
        entityId: target.id,
        description: `Reset password for ${target.firstName} ${target.lastName} (${target.email}).`,
        oldValues: {
          mustChangePassword: target.mustChangePassword,
          passwordChanged: false,
        },
        newValues: {
          mustChangePassword,
          passwordChanged: true,
          forceChangeOnNextLogin: mustChangePassword,
        },
        ipAddress,
        userAgent,
        clientHostName,
      },
    });
  });

  // Always sent, whatever their notice settings: an unexpected one is how
  // somebody finds out. The reset stands even if the notice can't be sent.
  await createSystemNotification({
    title: "Your password was reset",
    message: "An administrator set a new password for you and signed you out everywhere. If you didn't ask for this, tell HR or another administrator straight away.",
    severity: NotificationSeverity.WARNING,
    moduleKey: "identity",
    actionUrl: "/account/security",
    relatedType: "User",
    relatedId: target.id,
    recipients: [
      {
        userId: target.id,
        email: target.email,
        name: `${target.firstName} ${target.lastName}`,
        sendEmail: true,
      },
    ],
  }).catch((error) => console.error("Password reset notice failed:", error));

  revalidatePath(`/administration/access/users/${target.id}`);
  revalidatePath(`/administration/access/users/${target.id}/edit`);
  revalidatePath("/administration/access");

  return {
    status: "success",
    message: `Password updated. ${target.firstName} has been told and must choose their own at next sign-in.`,
  };
}

export type UserAccountLinkState = {
  status: "idle" | "success" | "error";
  message: string;
};

/**
 * Email the user a single-use link to choose their own password (preferred
 * over typing a password for them). Works for invited and active accounts.
 */
export async function sendUserPasswordLink(
  _previousState: UserAccountLinkState,
  formData: FormData,
): Promise<UserAccountLinkState> {
  const actor = await requireActor(
    "administration.manage",
    "identity.user.update",
  );

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const userId = String(formData.get("userId") ?? "").trim();
  const target = userId
    ? await prisma.user.findFirst({
        where: { id: userId, organizationId: await requireSessionOrganizationId() },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          status: true,
          organizationId: true,
        },
      })
    : null;

  if (!target) {
    return { status: "error", message: "We couldn't find this user. Their account may have been deleted — refresh the page." };
  }

  const ceiling = await assertCanManageUserAccount(actor.actor, target.id);

  if (ceiling) {
    return { status: "error", message: ceiling };
  }

  const purpose =
    target.status === UserAccountStatus.INVITED
      ? UserAuthTokenPurpose.INVITE
      : UserAuthTokenPurpose.PASSWORD_RESET;
  const { rawToken } = await issueAuthToken({
    userId: target.id,
    purpose,
    createdByUserId: actor.actor.userId,
  });

  await sendAccountLinkEmail({
    userId: target.id,
    email: target.email,
    firstName: target.firstName,
    purpose,
    rawToken,
  });

  const { ipAddress, userAgent, clientHostName } =
    await getAuditRequestMetadata(formData);
  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      organizationId: target.organizationId,
      moduleKey: "identity",
      action: "UPDATE",
      entityType: "User",
      entityId: target.id,
      description: `Emailed a ${purpose === UserAuthTokenPurpose.INVITE ? "set-up" : "password reset"} link to ${target.email}.`,
      ipAddress,
      userAgent,
      clientHostName,
    },
  });

  return {
    status: "success",
    message: `A ${purpose === UserAuthTokenPurpose.INVITE ? "set-up" : "reset"} link was emailed to ${target.email}.`,
  };
}

/** End every session for a user (lost device, suspected compromise). */
export async function signOutUserEverywhere(
  _previousState: UserAccountLinkState,
  formData: FormData,
): Promise<UserAccountLinkState> {
  const actor = await requireActor(
    "administration.manage",
    "identity.user.update",
    "identity.user.suspend",
  );

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const userId = String(formData.get("userId") ?? "").trim();
  const target = userId
    ? await prisma.user.findFirst({
        where: { id: userId, organizationId: await requireSessionOrganizationId() },
        select: { id: true, email: true, organizationId: true },
      })
    : null;

  if (!target) {
    return { status: "error", message: "We couldn't find this user. Their account may have been deleted — refresh the page." };
  }

  const ceiling = await assertCanManageUserAccount(actor.actor, target.id);

  if (ceiling) {
    return { status: "error", message: ceiling };
  }

  const count = await revokeAllUserSessions(target.id, "admin_revoked");

  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      organizationId: target.organizationId,
      moduleKey: "identity",
      action: "UPDATE",
      entityType: "User",
      entityId: target.id,
      description: `Signed ${target.email} out of ${count} session(s).`,
    },
  });

  revalidatePath(`/administration/access/users/${target.id}`);

  return {
    status: "success",
    message:
      count === 0
        ? "No active sessions to end."
        : `Ended ${count} active session${count === 1 ? "" : "s"}.`,
  };
}
