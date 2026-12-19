"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  ACCOUNTING_EXPORT_SETTING_CODE,
  accountingExportFromForm,
  parseAccountingExport,
  validateAccountingExport,
  type AccountingExportFieldErrors,
} from "@/src/modules/payroll/lib/accounting-export";

export type AccountingExportState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: AccountingExportFieldErrors;
};

/** Save the chart-of-accounts mapping for the payroll journal. Payroll setup; audited. */
export async function saveAccountingExport(_previous: AccountingExportState, formData: FormData): Promise<AccountingExportState> {
  const actor = await requireActor("payroll.setup", "payroll.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const settings = accountingExportFromForm(Object.fromEntries(formData.entries()));
  const fieldErrors = validateAccountingExport(settings);
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Every account needs a code and a name.", fieldErrors };
  }

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: ACCOUNTING_EXPORT_SETTING_CODE } },
    select: { value: true },
  });
  const before = parseAccountingExport(existing?.value ?? null);
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: ACCOUNTING_EXPORT_SETTING_CODE } },
      update: { value: settings, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: ACCOUNTING_EXPORT_SETTING_CODE,
        moduleKey: "payroll",
        name: "Accounting export",
        description: "Chart-of-accounts mapping, department split and file options for the payroll journal.",
        dataType: SettingDataType.JSON,
        value: settings,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: ACCOUNTING_EXPORT_SETTING_CODE,
      description: "Updated the payroll journal account mapping.",
      oldValues: before,
      newValues: settings,
      ...metadata,
    });
  });
  revalidatePath("/payroll/settings/accounting");
  revalidatePath("/reports/payroll/journal");
  return { status: "success", message: "Account mapping saved." };
}
