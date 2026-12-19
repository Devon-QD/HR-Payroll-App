"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";

export type SwitchFinancialInstitutionResult = {
  status: "success" | "error";
  message: string;
};

/**
 * Switch a bank off (nobody can choose it for a new bank account, and salary
 * payment files flag accounts still at it) or back on. Same permission as
 * editing a bank. Nothing else about the bank or its accounts changes.
 */
export async function setFinancialInstitutionActive(
  id: string,
  active: boolean,
): Promise<SwitchFinancialInstitutionResult> {
  const actor = await requireActor(
    "payroll.financial_institutions.manage",
    "payroll.manage",
    "payroll.ach.configure",
  );
  if (!actor.ok) return { status: "error", message: actor.message };

  if (
    !(await isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.PAYROLL_BANKING_ENABLED,
    ))
  ) {
    return { status: "error", message: "Payroll banking is switched off for this organisation." };
  }

  const bankId = typeof id === "string" ? id.trim() : "";
  if (!bankId) return { status: "error", message: "Bank details are missing." };

  const existing = await prisma.financialInstitution.findUnique({
    where: { id: bankId },
    select: { id: true, displayName: true, isActive: true, archivedAt: true, routingCode: true },
  });
  if (!existing) return { status: "error", message: "This bank is no longer there. Reload the page." };

  if (existing.isActive === active && (active ? existing.archivedAt == null : true)) {
    return {
      status: "success",
      message: active ? `${existing.displayName} is already on.` : `${existing.displayName} is already off.`,
    };
  }

  if (active && existing.routingCode) {
    const clash = await prisma.financialInstitution.findFirst({
      where: { routingCode: existing.routingCode, id: { not: existing.id }, isActive: true, archivedAt: null },
      select: { displayName: true },
    });
    if (clash) {
      return {
        status: "error",
        message: `${clash.displayName} already uses routing ${existing.routingCode}. Switch that bank off or change its routing first.`,
      };
    }
  }

  const updated = await prisma.financialInstitution.update({
    where: { id: existing.id },
    data: active ? { isActive: true, archivedAt: null } : { isActive: false, archivedAt: existing.archivedAt ?? new Date() },
    select: { id: true, displayName: true, isActive: true },
  });

  const organizationId = await getSessionOrganizationId();
  const metadata = await getAuditRequestMetadata();
  await recordAuditEvent(prisma, {
    userId: actor.actor.userId,
    organizationId: organizationId ?? null,
    moduleKey: "payroll",
    action: "UPDATE",
    entityType: "FinancialInstitution",
    entityId: updated.id,
    description: `${active ? "Switched on" : "Switched off"} bank ${updated.displayName}.`,
    oldValues: { isActive: existing.isActive },
    newValues: { isActive: updated.isActive },
    ...metadata,
  });

  revalidatePath("/payroll/settings");
  revalidatePath("/payroll/settings/ach");
  revalidatePath("/payroll/settings/ach/banks");

  return {
    status: "success",
    message: active
      ? `${updated.displayName} is on. It can be chosen for bank accounts again.`
      : `${updated.displayName} is off. Nobody can choose it for a new bank account. Accounts already at this bank are kept.`,
  };
}
