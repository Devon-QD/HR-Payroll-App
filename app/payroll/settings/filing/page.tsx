import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { SettingsPageTabs } from "@/src/components/settings/settings-page-tabs";
import { EmployerFilingForm } from "@/src/modules/payroll/components/employer-filing-form";
import { getEmployerFiling } from "@/src/modules/payroll/data/employer-filing";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export const metadata: Metadata = { title: "Employer filing details" };
export const dynamic = "force-dynamic";

/** Payroll settings → Employer filing details: numbers used on TD4 and NIS returns. */
export default async function EmployerFilingPage() {
  const capabilities = await requirePayrollViewAccess();
  const organization = await resolvePayrollOrganization();
  const details = await getEmployerFiling(organization.id);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Employer filing details"
        description="Your numbers with the Board of Inland Revenue and the National Insurance Board. They go on the TD4 file for e-Tax and on the NIS monthly return (NI 184 / NI 187)."
      />
      <SettingsPageTabs />
      <EmployerFilingForm details={details} canChange={capabilities.canAny("payroll.setup", "payroll.manage")} />
    </PageShell>
  );
}
