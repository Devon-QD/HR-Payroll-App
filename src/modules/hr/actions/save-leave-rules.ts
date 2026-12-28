"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  ABSENCE_GAP_DAYS_MAX,
  isAbsenceGapBasis,
  parseAbsenceGapDays,
  isPersonalAfterFirstMonths,
  isPersonalFromVacationMode,
  isShortNoticeMode,
  isSickLeaveEntry,
  LEAVE_RULES_SETTING_CODE,
  parseShortNoticeMinimumDays,
  SHORT_NOTICE_MINIMUM_DAYS_MAX,
  parsePersonalFirstMonths,
  PERSONAL_FIRST_MONTHS_MAX,
  PERSONAL_FIRST_MONTHS_MIN,
  parseLeaveRulesSettings,
  type LeaveRulesSettings,
} from "@/src/modules/hr/lib/leave-rules";

export type LeaveRulesFormState = { status: "idle" | "error" | "success"; message: string };

/** Settings → Leave → Leave rules: personal leave and short-notice requests. */
export async function saveLeaveRules(
  _previous: LeaveRulesFormState,
  formData: FormData,
): Promise<LeaveRulesFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const organizationRules = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: LEAVE_RULES_SETTING_CODE } },
    select: { value: true },
  });
  const current = parseLeaveRulesSettings(organizationRules?.value);
  let value: LeaveRulesSettings;

  if (formData.get("section") === "checks") {
    value = { ...current, secondCheck: formData.get("secondCheck") === "on" };
  } else if (formData.get("section") === "medical") {
    value = { ...current, officersSeeSickDocuments: formData.get("officersSeeSickDocuments") === "on" };
  } else if (formData.get("section") === "sick") {
    const sickLeaveEntry = formData.get("sickLeaveEntry");
    if (!isSickLeaveEntry(sickLeaveEntry)) {
      return { status: "error", message: "Choose when sick leave can be entered." };
    }
    value = { ...current, sickLeaveEntry };
  } else if (formData.get("section") === "absences") {
    const absenceGapBasis = formData.get("absenceGapBasis");
    if (!isAbsenceGapBasis(absenceGapBasis)) {
      return { status: "error", message: "Choose whether the gap counts working days or calendar days." };
    }
    const absenceGapDays = parseAbsenceGapDays(formData.get("absenceGapDays"));
    if (absenceGapDays == null) {
      return { status: "error", message: `Enter the days back at work, from 0 to ${ABSENCE_GAP_DAYS_MAX}.` };
    }
    value = { ...current, absenceGapDays, absenceGapBasis };
  } else if (formData.get("section") === "notice") {
    const shortNotice = formData.get("shortNotice");
    if (!isShortNoticeMode(shortNotice)) {
      return { status: "error", message: "Choose whether leave can be asked for at short notice." };
    }
    let shortNoticeMinimumDays = current.shortNoticeMinimumDays;
    if (shortNotice === "WITH_REASON") {
      const days = parseShortNoticeMinimumDays(formData.get("shortNoticeMinimumDays") || "0");
      if (days == null) {
        return {
          status: "error",
          message: `Enter the fewest days' notice, from 0 to ${SHORT_NOTICE_MINIMUM_DAYS_MAX}.`,
        };
      }
      shortNoticeMinimumDays = days;
    }
    value = { ...current, shortNotice, shortNoticeMinimumDays };
  } else {
    const mode = formData.get("personalFromVacation");
    if (!isPersonalFromVacationMode(mode)) {
      return { status: "error", message: "Choose whether personal leave comes out of vacation leave." };
    }
    let personalFirstMonths = current.personalFirstMonths;
    let personalAfterFirstMonths = current.personalAfterFirstMonths;
    if (mode === "FIRST_MONTHS") {
      const months = parsePersonalFirstMonths(formData.get("personalFirstMonths"));
      if (months == null) {
        return {
          status: "error",
          message: `Enter the number of months, from ${PERSONAL_FIRST_MONTHS_MIN} to ${PERSONAL_FIRST_MONTHS_MAX}.`,
        };
      }
      const after = formData.get("personalAfterFirstMonths");
      if (!isPersonalAfterFirstMonths(after)) {
        return { status: "error", message: "Choose what happens to personal leave after those months." };
      }
      personalFirstMonths = months;
      personalAfterFirstMonths = after;
    }
    value = { ...current, personalFromVacation: mode, personalFirstMonths, personalAfterFirstMonths };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const key = { organizationId_settingCode: { organizationId, settingCode: LEAVE_RULES_SETTING_CODE } };
  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({ where: key, select: { value: true } });
    await tx.domainSetting.upsert({
      where: key,
      update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: LEAVE_RULES_SETTING_CODE,
        moduleKey: "leave",
        name: "Leave rules",
        description: "Personal leave and vacation, leave asked for at short notice, when sick leave can be entered, and when separate requests count as one absence.",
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
      entityId: LEAVE_RULES_SETTING_CODE,
      description: "Updated the leave rules.",
      oldValues: before ? parseLeaveRulesSettings(before.value) : null,
      newValues: value,
      ...metadata,
    });
  });

  revalidatePath("/people/leave/rules");
  revalidatePath("/people/leave/new");
  revalidatePath("/me/leave");
  return { status: "success", message: "Leave rules saved." };
}
