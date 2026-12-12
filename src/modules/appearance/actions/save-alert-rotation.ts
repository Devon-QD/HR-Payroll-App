"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ALERT_ROTATION_SETTING_CODE,
  describeAlertRotation,
  parseAlertRotation,
} from "@/src/core/dashboard/alert-rotation";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SaveAlertRotationState = { status: "idle" | "success" | "error"; message?: string };

/** Settings → Branding & sign-in page → Rotating alerts on Home. Same permission as the theme; audited. */
export async function saveAlertRotation(
  _previous: SaveAlertRotationState,
  formData: FormData,
): Promise<SaveAlertRotationState> {
  const actor = await requireActor("administration.manage", "administration.manage_organization");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation is linked to your session." };

  const value = parseAlertRotation({
    kinds: formData.getAll("kinds"),
    withinDays: Number(formData.get("withinDays")) || null,
  });
  const where = { organizationId_settingCode: { organizationId, settingCode: ALERT_ROTATION_SETTING_CODE } };
  const existing = await prisma.domainSetting.findUnique({ where, select: { value: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where,
      update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: ALERT_ROTATION_SETTING_CODE,
        moduleKey: "ui",
        name: "Rotating alerts on Home",
        description: "Which kinds of alert take turns on Home's Needs you card, and how close their date must be.",
        dataType: SettingDataType.JSON,
        value,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: ALERT_ROTATION_SETTING_CODE,
      description: `Rotating alerts on Home set to: ${describeAlertRotation(value)}.`,
      oldValues: existing?.value ?? null,
      newValues: value,
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: `Rotating alerts: ${describeAlertRotation(value)}.` };
}
