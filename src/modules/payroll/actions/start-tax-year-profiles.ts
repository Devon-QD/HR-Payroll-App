"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getTaxYearPayees } from "@/src/modules/payroll/data/get-tax-year-checklist";
import { toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";
import { checklistTaxYear } from "@/src/modules/payroll/lib/tax-year-checklist";

export type StartTaxYearProfilesState = {
  status: "idle" | "success" | "error";
  message: string;
};

/**
 * Start next year's tax profiles: one DRAFT profile for every payee who has
 * no profile for the year yet. Additive only: existing profiles (any year,
 * any status) are never changed. The draft starts on the same defaults PAYE
 * uses when there is no profile (standard non-cumulative, no TD1). Without a
 * TD1 no personal allowance is given, so PAYE is higher until HR records it.
 */
export async function startTaxYearProfiles(
  _previous: StartTaxYearProfilesState,
  formData: FormData,
): Promise<StartTaxYearProfilesState> {
  const actor = await requireActor(
    "payroll.tax_profile.manage",
    "payroll.setup",
    "payroll.manage",
  );
  if (!actor.ok) return { status: "error", message: actor.message };

  const taxYear = Number(formData.get("taxYear"));
  const allowed = checklistTaxYear(toStatutoryAsOfKey(new Date()));
  if (!Number.isInteger(taxYear) || taxYear !== allowed) {
    return {
      status: "error",
      message: "Tax profiles can only be started for the year being prepared.",
    };
  }

  const organizationId = await requireSessionOrganizationId();
  const audit = await getAuditRequestMetadata(formData);
  const payees = (await getTaxYearPayees(organizationId, taxYear)).filter(
    (payee) => !payee.hasAnyForYear,
  );
  if (payees.length === 0) {
    return { status: "success", message: `Everyone already has a ${taxYear} tax profile.` };
  }

  const effectiveFrom = new Date(Date.UTC(taxYear, 0, 1));
  const created = await prisma.$transaction(async (tx) => {
    let count = 0;
    for (const payee of payees) {
      // Unique (employeeId, taxYear) guards against a double click.
      const existing = await tx.employeeTaxProfile.findUnique({
        where: { employeeId_taxYear: { employeeId: payee.employeeId, taxYear } },
        select: { id: true },
      });
      if (existing) continue;
      const profile = await tx.employeeTaxProfile.create({
        data: {
          organizationId,
          employeeId: payee.employeeId,
          taxYear,
          taxProfileStatus: "DRAFT",
          effectiveFrom,
          notes: payee.previous
            ? `Started for ${taxYear} (previous profile: ${payee.previous.taxYear}). Record the ${taxYear} TD1 to finish it.`
            : `Started for ${taxYear}. Record the TD1 to finish it.`,
          createdByUserId: actor.actor.userId,
          updatedByUserId: actor.actor.userId,
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "payroll",
        action: "CREATE",
        entityType: "EmployeeTaxProfile",
        entityId: profile.id,
        description: `Started a draft ${taxYear} tax profile.`,
        newValues: {
          employeeId: payee.employeeId,
          taxYear,
          taxProfileStatus: "DRAFT",
          fromTaxYear: payee.previous?.taxYear ?? null,
        },
        ...audit,
      });
      count += 1;
    }
    return count;
  });

  revalidatePath("/payroll");
  return {
    status: "success",
    message: `Started ${created} draft ${taxYear} tax profile${created === 1 ? "" : "s"}. Record each TD1 to finish them.`,
  };
}
