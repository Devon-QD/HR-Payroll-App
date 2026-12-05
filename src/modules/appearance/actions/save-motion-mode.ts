"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { MOTION_MODE_LABELS, MOTION_SETTING_CODE, parseMotionSetting } from "@/src/lib/theme/motion";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SaveMotionModeState = { status: "idle" | "success" | "error"; message?: string };

/** Settings → Appearance → Animations. Same permission as the theme; audited. */
export async function saveMotionMode(_previous: SaveMotionModeState, formData: FormData): Promise<SaveMotionModeState> {
  const actor = await requireActor("administration.manage", "administration.manage_organization");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation is linked to your session." };

  const mode = parseMotionSetting(String(formData.get("mode") ?? ""));
  const where = { organizationId_settingCode: { organizationId, settingCode: MOTION_SETTING_CODE } };
  const existing = await prisma.domainSetting.findUnique({ where, select: { value: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where,
      update: { value: { mode }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: MOTION_SETTING_CODE,
        moduleKey: "ui",
        name: "Animations",
        description: "Whether page, tab and sidebar animations play for everyone or follow each device's reduce-motion setting.",
        dataType: SettingDataType.JSON,
        value: { mode },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: MOTION_SETTING_CODE,
      description: `Animations set to "${MOTION_MODE_LABELS[mode]}".`,
      oldValues: existing?.value ?? null,
      newValues: { mode },
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: `Animations: ${MOTION_MODE_LABELS[mode].toLowerCase()}.` };
}
