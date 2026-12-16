import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  WorkforceStatutoryDefaultsSettings,
  type GroupProfileCounts,
} from "@/src/modules/payroll/components/workforce-statutory-defaults-settings";
import { getWorkforceStatutoryDefaults } from "@/src/modules/payroll/data/get-workforce-statutory-defaults";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import {
  DEFAULT_WORKFORCE_STATUTORY_DEFAULTS,
  KNOWN_CATEGORIES,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

export const metadata: Metadata = {
  title: "Deductions by group",
};

export const dynamic = "force-dynamic";

export default async function DeductionsByGroupPage() {
  const capabilities = await requirePayrollViewAccess();
  const organizationId = await getSessionOrganizationId();
  const defaults = organizationId ? await getWorkforceStatutoryDefaults(organizationId) : DEFAULT_WORKFORCE_STATUTORY_DEFAULTS;
  const counts: GroupProfileCounts = {};
  if (organizationId) {
    // board-allowed: payroll pays Board members
    const profiles = await prisma.payrollProfile.findMany({
      where: { employee: { organizationId, deletedAt: null } },
      select: {
        exemptFromNis: true,
        exemptFromHealthSurcharge: true,
        exemptFromPaye: true,
        employee: { select: { workforceCategory: true } },
      },
    });
    for (const group of KNOWN_CATEGORIES) {
      const own = profiles.filter((row) => row.employee.workforceCategory === group);
      const want = defaults[group] ?? { exemptFromNis: false, exemptFromHealthSurcharge: false, exemptFromPaye: false };
      counts[group] = {
        people: own.length,
        differ: own.filter(
          (row) =>
            row.exemptFromNis !== want.exemptFromNis ||
            row.exemptFromHealthSurcharge !== want.exemptFromHealthSurcharge ||
            row.exemptFromPaye !== want.exemptFromPaye,
        ).length,
      };
    }
  }
  return <WorkforceStatutoryDefaultsSettings defaults={defaults} counts={counts} canManage={capabilities.can("payroll.manage")} />;
}
