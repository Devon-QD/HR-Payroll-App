"use server";

/**
 * Settings → Statutory rates → Deductions by group: which deductions a new
 * payroll profile starts with for each group (staff, Board members, agents,
 * contractors). Each person keeps their own switches on their payroll
 * profile; saving here changes no one's profile.
 */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getWorkforceStatutoryDefaults } from "@/src/modules/payroll/data/get-workforce-statutory-defaults";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE,
  parseWorkforceStatutoryDefaults,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

export async function saveWorkforceStatutoryDefaults(input: { defaults: unknown }): Promise<{ ok: boolean; message: string }> {
  const gate = await requireActor("payroll.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const organization = await resolvePayrollOrganization({ actorUserId: gate.actor.userId });
  const before = await getWorkforceStatutoryDefaults(organization.id);
  const value = parseWorkforceStatutoryDefaults(input?.defaults);
  const metadata = await getAuditRequestMetadata();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: organization.id, settingCode: WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE } },
      select: { id: true },
    });
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, status: "ACTIVE" } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: organization.id,
          settingCode: WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE,
          moduleKey: "payroll",
          name: "Deductions by group",
          description: "Which deductions a new payroll profile starts with, for each group.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...metadata,
      userId: gate.actor.userId,
      organizationId: organization.id,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE,
      description: "Deductions by group saved.",
      oldValues: before,
      newValues: value,
    });
  });
  revalidatePath("/payroll/settings/deductions-by-group");
  return { ok: true, message: "Deductions by group saved. People's own payroll profiles are unchanged." };
}
