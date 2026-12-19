"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  EMPLOYER_FILING_SETTING_CODE,
  parseEmployerFiling,
  validateEmployerFiling,
  type EmployerFilingFieldErrors,
} from "@/src/modules/payroll/lib/employer-filing";

export type EmployerFilingState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: EmployerFilingFieldErrors;
};

/** Save the employer's BIR, PAYE and NIS numbers for statutory returns. Payroll setup; audited. */
export async function saveEmployerFiling(_previous: EmployerFilingState, formData: FormData): Promise<EmployerFilingState> {
  const actor = await requireActor("payroll.setup", "payroll.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const typed = parseEmployerFiling(Object.fromEntries(formData.entries()));
  const { details, fieldErrors } = validateEmployerFiling(typed);
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: EMPLOYER_FILING_SETTING_CODE } },
    select: { value: true },
  });
  const before = parseEmployerFiling(existing?.value ?? null);
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: EMPLOYER_FILING_SETTING_CODE } },
      update: { value: details, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: EMPLOYER_FILING_SETTING_CODE,
        moduleKey: "payroll",
        name: "Employer filing details",
        description: "Employer BIR number, PAYE account, NIS registration, trade name and address for TD4 and NIS returns.",
        dataType: SettingDataType.JSON,
        value: details,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: EMPLOYER_FILING_SETTING_CODE,
      description: "Updated employer filing details (BIR, PAYE, NIS registration).",
      oldValues: before,
      newValues: details,
      ...metadata,
    });
  });
  revalidatePath("/payroll/settings/filing");
  revalidatePath("/reports/payroll/td4");
  revalidatePath("/reports/payroll/nis-return");
  return { status: "success", message: "Employer filing details saved." };
}
