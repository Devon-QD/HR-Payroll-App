"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  DEFAULT_LEAVE_FORFEITURE_SETTINGS,
  LEAVE_FORFEITURE_SETTING_CODE,
  MAX_FORFEITURE_NOTICE_DAYS,
  MIN_FORFEITURE_NOTICE_DAYS,
  parseForfeitureNoticeDays,
  parseLeaveForfeitureSettings,
  type LeaveForfeitureSettings,
} from "@/src/modules/hr/lib/leave-forfeiture-settings";

export type LeaveForfeitureFormState = { status: "idle" | "error" | "success"; message: string };

/** Settings → Leave → Leave rules → who hears about leave about to be lost, and when. */
export async function saveLeaveForfeitureSettings(
  _previous: LeaveForfeitureFormState,
  formData: FormData,
): Promise<LeaveForfeitureFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const on = (key: string) => formData.get(key) === "on";
  const codes = String(formData.get("notifyHrRoleCodes") ?? "")
    .split(/[,;\s]+/)
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  const noticeDays = parseForfeitureNoticeDays(formData.get("noticeDays"));
  if (noticeDays == null) {
    return {
      status: "error",
      message: `Warn between ${MIN_FORFEITURE_NOTICE_DAYS} and ${MAX_FORFEITURE_NOTICE_DAYS} days before leave is lost.`,
    };
  }
  const value: LeaveForfeitureSettings = {
    notifyEmployee: on("notifyEmployee"),
    notifySupervisor: on("notifySupervisor"),
    notifyLeaveManagers: on("notifyLeaveManagers"),
    sendEmailAlerts: on("sendEmailAlerts"),
    notifyHrRoleCodes: codes.length ? codes : [...DEFAULT_LEAVE_FORFEITURE_SETTINGS.notifyHrRoleCodes],
    noticeDays,
    warnCarriedOver: on("warnCarriedOver"),
  };

  const metadata = await getAuditRequestMetadata(formData);
  const key = { organizationId_settingCode: { organizationId, settingCode: LEAVE_FORFEITURE_SETTING_CODE } };
  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({ where: key, select: { value: true } });
    await tx.domainSetting.upsert({
      where: key,
      update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: LEAVE_FORFEITURE_SETTING_CODE,
        moduleKey: "leave",
        name: "Vacation use-or-lose alerts",
        description: "Who is warned before unused or carried-over leave is lost, and how early.",
        dataType: SettingDataType.JSON,
        value,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: LEAVE_FORFEITURE_SETTING_CODE,
      description: "Updated who is told about vacation about to be lost.",
      oldValues: before ? parseLeaveForfeitureSettings(before.value) : null,
      newValues: value,
      ...metadata,
    });
  });

  revalidatePath("/people/leave/rules");
  revalidatePath("/people/leave/workflow");
  revalidatePath("/administration/settings");
  return { status: "success", message: "Use-or-lose alerts saved." };
}
