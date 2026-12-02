import { EmploymentStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";
import {
  buildTaxYearChecklist,
  checklistTaxYear,
  rateTableStatus,
  type TaxYearChecklist,
} from "@/src/modules/payroll/lib/tax-year-checklist";
import {
  TAX_PROFILE_ON_FILE_STATUSES,
  taxProfileApplies,
} from "@/src/modules/payroll/lib/tax-year-readiness";

const dateKey = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Active payees who need a tax profile for `taxYear`, with what they have.
 * Same payee set as the readiness directory (active or on-leave, not archived;
 * Board members included because they are PAYE-only).
 */
export async function getTaxYearPayees(organizationId: string, taxYear: number) {
  // board-allowed: payroll pays Board members (PAYE only)
  const employees = await prisma.employee.findMany({
    where: {
      organizationId,
      isArchived: false,
      employmentStatus: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE] },
    },
    select: {
      id: true,
      workforceCategory: true,
      payrollProfile: { select: { exemptFromPaye: true } },
      taxProfiles: {
        where: { taxYear: { lte: taxYear } },
        orderBy: { taxYear: "desc" },
        take: 2,
        select: {
          taxYear: true,
          taxProfileStatus: true,
          td1Submitted: true,
        },
      },
    },
  });

  const onFile = new Set<string>(TAX_PROFILE_ON_FILE_STATUSES);
  return employees
    .filter((employee) =>
      taxProfileApplies({
        workforceCategory: employee.workforceCategory,
        exemptFromPaye: employee.payrollProfile?.exemptFromPaye ?? false,
      }),
    )
    .map((employee) => {
      const current = employee.taxProfiles.find(
        (p) => p.taxYear === taxYear && onFile.has(p.taxProfileStatus),
      );
      const hasAnyForYear = employee.taxProfiles.some((p) => p.taxYear === taxYear);
      const previous = employee.taxProfiles.find((p) => p.taxYear < taxYear) ?? null;
      return {
        employeeId: employee.id,
        hasProfile: Boolean(current),
        /** A row exists for the year in any status (never create a second). */
        hasAnyForYear,
        td1Submitted: current?.td1Submitted ?? false,
        previous,
      };
    });
}

/** The year-end checklist for the readiness page, or null outside Oct–Mar. */
export async function getTaxYearChecklist(
  today: Date = new Date(),
): Promise<TaxYearChecklist | null> {
  const taxYear = checklistTaxYear(toStatutoryAsOfKey(today));
  if (taxYear == null) return null;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;

  const [paye, health, nis, payees] = await Promise.all([
    prisma.payeTaxConfig.findMany({
      where: { organizationId },
      select: { id: true, effectiveFrom: true, isActive: true },
    }),
    prisma.healthSurchargeConfig.findMany({
      where: { organizationId },
      select: { id: true, effectiveFrom: true, isActive: true },
    }),
    prisma.nisEarningsClass.findMany({
      where: { organizationId, isActive: true },
      select: { effectiveFrom: true },
    }),
    getTaxYearPayees(organizationId, taxYear),
  ]);

  const asVersions = (rows: { id: string; effectiveFrom: Date; isActive: boolean }[]) =>
    rows.map((row) => ({ id: row.id, effectiveFrom: dateKey(row.effectiveFrom), isActive: row.isActive }));

  return buildTaxYearChecklist({
    taxYear,
    paye: rateTableStatus(taxYear, asVersions(paye)),
    healthSurcharge: rateTableStatus(taxYear, asVersions(health)),
    nisYears: [...new Set(nis.map((row) => row.effectiveFrom.getUTCFullYear()))],
    profiles: {
      needing: payees.length,
      withProfile: payees.filter((p) => p.hasProfile).length,
      withTd1: payees.filter((p) => p.td1Submitted).length,
    },
  });
}
