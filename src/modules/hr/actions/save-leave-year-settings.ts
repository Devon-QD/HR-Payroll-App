"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  isLeaveYearBasis,
  LEAVE_YEAR_BASIS_LABELS,
  LEAVE_YEAR_SETTING_CODE,
} from "@/src/modules/hr/lib/leave-year";
import { loadOrganizationLeaveYearBasis } from "@/src/modules/hr/services/rolling-leave-cycles";

export type LeaveYearSettingsState = {
  status: "idle" | "error" | "success";
  message: string;
};

/**
 * Organisation leave year. Applies to leave balances created from now on;
 * cycles that already exist are never rewritten. Audited.
 */
export async function saveLeaveYearSettings(
  _previous: LeaveYearSettingsState,
  formData: FormData,
): Promise<LeaveYearSettingsState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organisation for this session." };
  }

  const basis = formData.get("basis");
  if (!isLeaveYearBasis(basis)) {
    return { status: "error", message: "Choose how the leave year runs." };
  }

  const before = await loadOrganizationLeaveYearBasis(prisma, organizationId);
  if (before === basis) {
    return { status: "success", message: "No change: the leave year is already set to that." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: LEAVE_YEAR_SETTING_CODE,
        },
      },
      update: {
        value: { basis },
        version: { increment: 1 },
        status: ConfigurationStatus.ACTIVE,
      },
      create: {
        organizationId,
        settingCode: LEAVE_YEAR_SETTING_CODE,
        moduleKey: "leave",
        name: "Leave year",
        description:
          "How leave years run: contract period, calendar year or each employee's anniversary. Applies to leave balances created after the change.",
        dataType: SettingDataType.JSON,
        value: { basis },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: LEAVE_YEAR_SETTING_CODE,
      description: `Leave year changed from "${LEAVE_YEAR_BASIS_LABELS[before]}" to "${LEAVE_YEAR_BASIS_LABELS[basis]}".`,
      oldValues: { basis: before },
      newValues: { basis },
      ...metadata,
    });
  });

  revalidatePath("/people/leave/year");
  revalidatePath("/people/leave/types");
  return {
    status: "success",
    message:
      "Leave year saved. It applies to leave balances created from now on; existing leave cycles are unchanged.",
  };
}
