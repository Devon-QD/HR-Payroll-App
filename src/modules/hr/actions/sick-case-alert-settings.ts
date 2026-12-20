"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getSickCaseAlertSettings } from "@/src/modules/hr/data/get-sick-case-alerts";
import { checkSickCaseAlerts, SICK_CASE_ALERT_SETTING_CODE } from "@/src/modules/hr/lib/sick-case-alerts";

export type SickCaseAlertState = { status: "idle" | "error" | "success"; message: string };

/** When sick leave case reminders show on Home and the calendar. Audited. */
export async function saveSickCaseAlertSettings(_previous: SickCaseAlertState, formData: FormData): Promise<SickCaseAlertState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  const checked = checkSickCaseAlerts(Object.fromEntries(["reviewWarningDays", "certificateWarningDays", "nisWarningDays", "readyToCloseDays"].map((key) => [key, String(formData.get(key) ?? "")])));
  if (!checked.ok) return { status: "error", message: checked.message };
  const before = await getSickCaseAlertSettings(organizationId);
  if (JSON.stringify(before) === JSON.stringify(checked.settings)) return { status: "success", message: "No change." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: SICK_CASE_ALERT_SETTING_CODE } },
      update: { value: checked.settings, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: SICK_CASE_ALERT_SETTING_CODE,
        moduleKey: "hr",
        name: "Sick leave case reminders",
        description: "When reviews, certificates running out, NIS claims and cases ready to close show on Home and the calendar.",
        dataType: SettingDataType.JSON,
        value: checked.settings,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId, organizationId, moduleKey: "hr", action: "UPDATE",
      entityType: "DomainSetting", entityId: SICK_CASE_ALERT_SETTING_CODE,
      description: "Changed when sick leave case reminders show.",
      oldValues: before, newValues: checked.settings,
      ...metadata,
    });
  });
  revalidatePath("/people/leave/sick-policies");
  revalidatePath("/", "layout");
  return { status: "success", message: "Saved." };
}
