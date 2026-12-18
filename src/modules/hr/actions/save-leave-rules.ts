"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  isPersonalFromVacationMode,
  LEAVE_RULES_SETTING_CODE,
  parseLeaveRulesSettings,
  type LeaveRulesSettings,
} from "@/src/modules/hr/lib/leave-rules";

export type LeaveRulesFormState = { status: "idle" | "error" | "success"; message: string };

/** Settings → Leave → Leave rules: whether personal leave comes out of vacation. */
export async function saveLeaveRules(
  _previous: LeaveRulesFormState,
  formData: FormData,
): Promise<LeaveRulesFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation for this session." };

  const mode = formData.get("personalFromVacation");
  if (!isPersonalFromVacationMode(mode)) {
    return { status: "error", message: "Choose whether personal leave comes out of vacation leave." };
  }
  const value: LeaveRulesSettings = { personalFromVacation: mode };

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
        description: "Whether personal leave is taken from vacation leave.",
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
      description: "Updated whether personal leave is taken from vacation leave.",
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
