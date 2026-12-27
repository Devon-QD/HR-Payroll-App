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
  LEAVE_PART_MONTHS,
  LEAVE_PART_MONTHS_LABELS,
  isServiceBreak,
  LEAVE_SERVICE_BREAK_LIMIT,
  LEAVE_SERVICE_FROM,
  LEAVE_SERVICE_FROM_LABELS,
  LEAVE_SERVICE_MONTHS,
  LEAVE_SERVICE_MONTHS_LABELS,
  LEAVE_YEAR_BASIS_LABELS,
  LEAVE_YEAR_SETTING_CODE,
  type LeavePartMonths,
  type LeaveCounting,
  type LeaveServiceFrom,
  type LeaveServiceMonths,
} from "@/src/modules/hr/lib/leave-year";
import {
  loadOrganizationLeaveCounting,
  loadOrganizationLeaveYearBasis,
} from "@/src/modules/hr/services/rolling-leave-cycles";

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
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const basis = formData.get("basis");
  if (!isLeaveYearBasis(basis)) {
    return { status: "error", message: "Choose how the leave year runs." };
  }

  const before = await loadOrganizationLeaveYearBasis(prisma, organizationId);
  if (before === basis) {
    return { status: "success", message: "No change: the leave year is already set to that." };
  }

  const counting = await loadOrganizationLeaveCounting(prisma, organizationId);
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
        value: { basis, ...counting },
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
        value: { basis, ...counting },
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

/**
 * How part months and months of service count for leave. Kept in the same
 * setting as the leave year. Applies to leave balances created from now on.
 */
export async function saveLeaveCountingSettings(
  _previous: LeaveYearSettingsState,
  formData: FormData,
): Promise<LeaveYearSettingsState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const partMonths = formData.get("partMonths");
  const serviceMonths = formData.get("serviceMonths");
  if (!(LEAVE_PART_MONTHS as readonly unknown[]).includes(partMonths)) {
    return { status: "error", message: "Choose how a part month counts." };
  }
  if (!(LEAVE_SERVICE_MONTHS as readonly unknown[]).includes(serviceMonths)) {
    return { status: "error", message: "Choose how months of service count." };
  }
  const serviceFrom = formData.get("serviceFrom");
  if (!(LEAVE_SERVICE_FROM as readonly unknown[]).includes(serviceFrom)) {
    return { status: "error", message: "Choose where service starts." };
  }
  const typedBreak = formData.get("serviceBreakDays");
  const serviceBreakDays = typeof typedBreak === "string" && /^\d+$/.test(typedBreak.trim()) ? Number(typedBreak) : NaN;
  if (!isServiceBreak(serviceBreakDays)) {
    return { status: "error", message: `Enter the longest break as whole days, from 0 to ${LEAVE_SERVICE_BREAK_LIMIT}.` };
  }
  const next: LeaveCounting = {
    partMonths: partMonths as LeavePartMonths,
    serviceMonths: serviceMonths as LeaveServiceMonths,
    serviceFrom: serviceFrom as LeaveServiceFrom,
    serviceBreakDays,
  };

  const [basis, before] = await Promise.all([
    loadOrganizationLeaveYearBasis(prisma, organizationId),
    loadOrganizationLeaveCounting(prisma, organizationId),
  ]);
  if (before.partMonths === next.partMonths && before.serviceMonths === next.serviceMonths && before.serviceFrom === next.serviceFrom && before.serviceBreakDays === next.serviceBreakDays) {
    return { status: "success", message: "No change." };
  }

  const changes: string[] = [];
  if (before.partMonths !== next.partMonths) {
    changes.push(`part month: "${LEAVE_PART_MONTHS_LABELS[before.partMonths]}" to "${LEAVE_PART_MONTHS_LABELS[next.partMonths]}"`);
  }
  if (before.serviceMonths !== next.serviceMonths) {
    changes.push(`months of service: "${LEAVE_SERVICE_MONTHS_LABELS[before.serviceMonths]}" to "${LEAVE_SERVICE_MONTHS_LABELS[next.serviceMonths]}"`);
  }

  if (before.serviceFrom !== next.serviceFrom) {
    changes.push(`service counted: "${LEAVE_SERVICE_FROM_LABELS[before.serviceFrom]}" to "${LEAVE_SERVICE_FROM_LABELS[next.serviceFrom]}"`);
  }
  if (before.serviceBreakDays !== next.serviceBreakDays) {
    changes.push(`longest break for a renewal: ${before.serviceBreakDays} to ${next.serviceBreakDays} days`);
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
        value: { basis, ...next },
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
        value: { basis, ...next },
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
      description: `Leave counting changed: ${changes.join("; ")}.`,
      oldValues: before,
      newValues: next,
      ...metadata,
    });
  });

  revalidatePath("/people/leave/year");
  return {
    status: "success",
    message:
      "Saved. It applies to leave balances created from now on; existing leave balances are unchanged.",
  };
}
