"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getPayrollRetention } from "@/src/modules/payroll/data/payroll-retention";
import { PAYROLL_RETENTION_SETTING_CODE, readRetentionYears } from "@/src/modules/payroll/lib/payroll-retention";

export type PayrollRetentionState = { status: "idle" | "error" | "success"; message: string };

const describe = (years: number | null) => (years == null ? "no limit" : `${years} year${years === 1 ? "" : "s"}`);

/** How long posted payroll is kept before it can be deleted. Administrators only; audited. */
export async function setPayrollRetention(_previous: PayrollRetentionState, formData: FormData): Promise<PayrollRetentionState> {
  const actor = await requireActor("administration.manage", "administration.manage_domain_setting");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const read = readRetentionYears(String(formData.get("years") ?? ""));
  if (!read.ok) return { status: "error", message: read.message };
  const before = (await getPayrollRetention(organizationId)).years;
  if (before === read.years) return { status: "success", message: "No change." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: PAYROLL_RETENTION_SETTING_CODE } },
      update: { value: { years: read.years }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: PAYROLL_RETENTION_SETTING_CODE,
        moduleKey: "payroll",
        name: "Keep payroll records",
        description: "How many years after the month they pay posted pay runs are kept before they can be deleted.",
        dataType: SettingDataType.JSON,
        value: { years: read.years },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: PAYROLL_RETENTION_SETTING_CODE,
      description: `Keep payroll records changed from ${describe(before)} to ${describe(read.years)}.`,
      oldValues: { years: before },
      newValues: { years: read.years },
      ...metadata,
    });
  });
  revalidatePath("/settings/security");
  revalidatePath("/payroll/runs", "layout");
  return {
    status: "success",
    message: read.years == null ? "Saved: no limit. Posted pay runs follow the Deleting records switch." : `Saved: posted payroll is kept for ${describe(read.years)}.`,
  };
}
