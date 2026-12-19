"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadLeaveCalendarVisibility } from "@/src/modules/hr/data/get-leave-calendar";
import {
  isLeaveCalendarVisibilityMode,
  LEAVE_CALENDAR_VISIBILITY_LABELS,
  LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
} from "@/src/modules/hr/lib/leave-calendar-visibility";

export type LeaveCalendarVisibilityState = {
  status: "idle" | "error" | "success";
  message: string;
};

/** Settings → Leave → Who's Out visibility. HR only; audited. */
export async function saveLeaveCalendarVisibility(
  _previous: LeaveCalendarVisibilityState,
  formData: FormData,
): Promise<LeaveCalendarVisibilityState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const mode = formData.get("mode");
  if (!isLeaveCalendarVisibilityMode(mode)) {
    return { status: "error", message: "Choose who can see whose leave." };
  }
  const value = {
    mode,
    managersSeePeers: formData.get("managersSeePeers") === "on",
    everyoneSeesOutToday: formData.get("everyoneSeesOutToday") === "on",
  };

  const before = await loadLeaveCalendarVisibility(organizationId);
  if (
    before.saved &&
    before.mode === value.mode &&
    before.managersSeePeers === value.managersSeePeers &&
    before.everyoneSeesOutToday === value.everyoneSeesOutToday
  ) {
    return { status: "success", message: "No change: Who's Out visibility is already set to that." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
        },
      },
      update: {
        value,
        version: { increment: 1 },
        status: ConfigurationStatus.ACTIVE,
      },
      create: {
        organizationId,
        settingCode: LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
        moduleKey: "leave",
        name: "Who's Out visibility",
        description: "Who can see whose leave on the Who's Out calendar.",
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
      entityId: LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
      description: `Who's Out visibility set to "${LEAVE_CALENDAR_VISIBILITY_LABELS[mode].label}"${value.managersSeePeers ? ", managers see each other" : ""}${value.everyoneSeesOutToday ? ", everyone sees who is out today" : ""}.`,
      oldValues: before.saved
        ? { mode: before.mode, managersSeePeers: before.managersSeePeers, everyoneSeesOutToday: before.everyoneSeesOutToday }
        : null,
      newValues: value,
      ...metadata,
    });
  });

  revalidatePath("/people/leave/visibility");
  revalidatePath("/people/leave/calendar");
  return { status: "success", message: "Who's Out visibility saved. It applies straight away." };
}
