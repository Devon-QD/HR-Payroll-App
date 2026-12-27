"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { CELEBRATIONS_SETTING_CODE } from "@/src/lib/celebrations";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SaveCelebrationsState = { status: "idle" | "success" | "error"; message: string };

/** Settings → Branding: small celebrations and thanks for the whole organisation. Audited. */
export async function saveCelebrations(_previous: SaveCelebrationsState, formData: FormData): Promise<SaveCelebrationsState> {
  const actor = await requireActor("administration.manage", "administration.manage_organization");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation is linked to your session." };

  const enabled = formData.get("enabled") === "on";
  const where = { organizationId_settingCode: { organizationId, settingCode: CELEBRATIONS_SETTING_CODE } };
  const existing = await prisma.domainSetting.findUnique({ where, select: { value: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where,
      update: { value: { enabled }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: CELEBRATIONS_SETTING_CODE,
        moduleKey: "ui",
        name: "Small celebrations and thanks",
        description: "Whether people can send thank-you notes and see small celebrations, such as a work anniversary on their own page.",
        dataType: SettingDataType.JSON,
        value: { enabled },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: CELEBRATIONS_SETTING_CODE,
      description: `Small celebrations and thanks turned ${enabled ? "on" : "off"}.`,
      oldValues: existing?.value ?? null,
      newValues: { enabled },
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: `Small celebrations and thanks are ${enabled ? "on" : "off"}.` };
}
