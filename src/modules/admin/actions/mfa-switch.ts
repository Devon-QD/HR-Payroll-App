"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { MFA_SWITCH_SETTING_CODE } from "@/src/modules/auth/lib/mfa-switch";

export type MfaSwitchState = { status: "idle" | "error" | "success"; message: string };

/** Switch two-step verification on (normal) or off (testing). Administrators only; audited. */
export async function setMfaSwitch(_previous: MfaSwitchState, formData: FormData): Promise<MfaSwitchState> {
  const actor = await requireActor("administration.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const enabled = formData.get("enabled") === "on";
  const before = await isMfaEnforced(organizationId);
  if (before === enabled) {
    return { status: "success", message: enabled ? "Two-step verification is already on." : "Two-step verification is already off." };
  }
  // Switching it off removes the check for everyone, so it takes a fresh code
  // itself. Switching it on doesn't: nobody is asked for codes until then.
  if (!enabled) {
    const stepUp = await requireRecentMfa({ next: "/settings/security" });
    if (!stepUp.ok) return { status: "error", message: stepUp.message };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: MFA_SWITCH_SETTING_CODE } },
      update: { value: { enabled }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: MFA_SWITCH_SETTING_CODE,
        moduleKey: "admin",
        name: "Two-step verification",
        description: "Whether sign-in and sensitive actions ask for a code from an authenticator app (off only while testing).",
        dataType: SettingDataType.JSON,
        value: { enabled },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "admin",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: MFA_SWITCH_SETTING_CODE,
      description: enabled
        ? "Switched two-step verification ON for the whole site."
        : "Switched two-step verification OFF for the whole site (testing).",
      oldValues: { enabled: before },
      newValues: { enabled },
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: enabled
      ? "Two-step verification is on. People with an authenticator are asked for a code at their next sign-in."
      : "Two-step verification is off for everyone. Switch it back on before you go live.",
  };
}
