"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { assertCanManageUserAccount } from "@/src/modules/admin/lib/privilege-ceiling";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { revokeUserMfa } from "@/src/modules/auth/services/user-mfa";

export type ResetUserMfaFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

const MIN_REASON_LENGTH = 10;

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Administrator reset of another user's two-step verification (lost phone).
 * Revokes their authenticator and recovery codes and signs them out
 * everywhere; they set it up again at next sign-in. Requires a reason, the
 * actor's own fresh step-up, and is audited (MFA_RESET).
 */
export async function resetUserMfa(
  _previousState: ResetUserMfaFormState,
  formData: FormData,
): Promise<ResetUserMfaFormState> {
  const actor = await requireActor(
    "administration.manage",
    "identity.user.update",
  );

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const userId = textValue(formData, "userId");
  const reason = textValue(formData, "reason");

  if (!userId) {
    return { status: "error", message: "Something went wrong opening this user. Refresh the page and try again." };
  }

  if (userId === actor.actor.userId) {
    return {
      status: "error",
      message:
        "You can't reset your own two-step verification. Ask another administrator.",
    };
  }

  if (reason.length < MIN_REASON_LENGTH) {
    return {
      status: "error",
      message: `Give a reason of at least ${MIN_REASON_LENGTH} characters (for example how the user's identity was confirmed).`,
    };
  }

  const stepUp = await requireRecentMfa({
    next: `/administration/access/users/${userId}`,
  });
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const target = await prisma.user.findFirst({
    where: { id: userId, organizationId: await requireSessionOrganizationId() },
    select: { id: true, email: true, organizationId: true },
  });

  if (!target) {
    return { status: "error", message: "We couldn't find this user. Their account may have been deleted — refresh the page." };
  }

  const ceiling = await assertCanManageUserAccount(actor.actor, target.id);
  if (ceiling) {
    return { status: "error", message: ceiling };
  }

  const metadata = await getAuditRequestMetadata(formData);

  const result = await prisma.$transaction(async (tx) => {
    const revoked = await revokeUserMfa({
      userId: target.id,
      revokedByUserId: actor.actor.userId,
      reason: `admin_reset: ${reason}`,
      db: tx,
    });

    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId: target.organizationId,
      moduleKey: "auth",
      action: "MFA_RESET",
      entityType: "User",
      entityId: target.id,
      description: `Reset two-step verification for ${target.email}.`,
      newValues: {
        reason,
        factorsRevoked: revoked.factorsRevoked,
        sessionsRevoked: revoked.sessionsRevoked,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    });

    return revoked;
  });

  revalidatePath(`/administration/access/users/${target.id}`);

  return {
    status: "success",
    message:
      result.factorsRevoked > 0
        ? "Two-step verification was reset. The user was signed out and will set it up again at next sign-in."
        : "This user had no active two-step verification. Nothing was changed.",
  };
}
