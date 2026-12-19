"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { TD4_MAPPING_SETTING_CODE, parseTd4Mapping, td4MappingFromForm } from "@/src/modules/payroll/lib/td4-mapping";

export type Td4ActionState = { status: "idle" | "error" | "success"; message: string };

/** Save which TD4 field each pay item is reported in. Payroll setup; audited. */
export async function saveTd4PayItems(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor("payroll.setup", "payroll.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const mapping = td4MappingFromForm(Object.fromEntries(formData.entries()));
  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: TD4_MAPPING_SETTING_CODE } },
    select: { value: true },
  });
  const before = parseTd4Mapping(existing?.value ?? null);
  // Keep choices for items not on the form (e.g. no longer paid this year).
  const merged = { items: { ...before.items, ...mapping.items } };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: TD4_MAPPING_SETTING_CODE } },
      update: { value: merged, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: TD4_MAPPING_SETTING_CODE,
        moduleKey: "payroll",
        name: "TD4 pay items",
        description: "Which TD4 field each pay item is reported in.",
        dataType: SettingDataType.JSON,
        value: merged,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: TD4_MAPPING_SETTING_CODE,
      description: "Updated the TD4 field for pay items.",
      oldValues: before,
      newValues: merged,
      ...metadata,
    });
  });
  revalidatePath("/payroll/settings/td4");
  revalidatePath("/reports/payroll/td4");
  return { status: "success", message: "TD4 pay items saved." };
}

/**
 * Answer "did we pay this person before their first EdgeConnect payslip?"
 * for one income year. Payroll setup or payroll managers; audited.
 */
export async function answerTd4PaidBefore(_previous: Td4ActionState, formData: FormData): Promise<Td4ActionState> {
  const actor = await requireActor("payroll.setup", "payroll.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const employeeId = String(formData.get("employeeId") ?? "");
  const year = Number(formData.get("year"));
  const answer = String(formData.get("answer") ?? "");
  if (!employeeId || !Number.isInteger(year) || year < 2000 || year > 2100 || (answer !== "yes" && answer !== "no")) {
    return { status: "error", message: "Choose yes or no." };
  }
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, organizationId }, select: { id: true, firstName: true, lastName: true } });
  if (!employee) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };

  const paidBeforeEdgeConnect = answer === "yes";
  const key = { organizationId_employeeId_incomeYear: { organizationId, employeeId, incomeYear: year } };
  const before = await prisma.td4EmployeeYear.findUnique({ where: key, select: { paidBeforeEdgeConnect: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const row = await tx.td4EmployeeYear.upsert({
      where: key,
      update: { paidBeforeEdgeConnect, decidedByUserId: actor.actor.userId, decidedAt: new Date() },
      create: { organizationId, employeeId, incomeYear: year, paidBeforeEdgeConnect, decidedByUserId: actor.actor.userId },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: before ? "UPDATE" : "CREATE",
      entityType: "Td4EmployeeYear",
      entityId: row.id,
      description: `TD4 ${year}: ${employee.firstName} ${employee.lastName} ${paidBeforeEdgeConnect ? "was" : "was not"} paid by us before their first EdgeConnect payslip.`,
      oldValues: before ?? undefined,
      newValues: { employeeId, incomeYear: year, paidBeforeEdgeConnect },
      ...metadata,
    });
  });
  revalidatePath("/reports/payroll/td4");
  return {
    status: "success",
    message: paidBeforeEdgeConnect
      ? `Saved. Enter ${employee.firstName}'s pay from us before EdgeConnect as an opening balance.`
      : `Saved. ${employee.firstName}'s TD4 covers EdgeConnect pay only.`,
  };
}
