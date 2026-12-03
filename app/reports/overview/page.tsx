import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { OrganisationOverviewView } from "@/src/modules/reports/components/organisation-overview";
import { getOrganisationOverview } from "@/src/modules/reports/data/get-organisation-overview";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";

export const metadata: Metadata = {
  title: "Organisation overview",
};

export const dynamic = "force-dynamic";

/**
 * Reports → Organisation overview (GM, and the printable Board pack).
 * People and service figures for anyone with reports access; payroll totals
 * for payroll and the Executive / Finance manager roles; assets for the
 * assets team and executives. Never individual pay.
 */
export default async function OrganisationOverviewPage() {
  const capabilities = await requireReportsHubAccess();
  if (!capabilities.canAny("reports.view", "administration.view")) notFound();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  const executive = capabilities.roleCodes.some((code) => code === "EXECUTIVE" || code === "FINANCE_MANAGER");
  const [data, chrome] = await Promise.all([
    getOrganisationOverview(organizationId, {
      includePayroll: executive || capabilities.canAny("payroll.view", "payroll.manage"),
      includeAssets: executive || capabilities.canAny("assets.view", "assets.manage"),
    }),
    getApplicationChrome(),
  ]);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Organisation overview"
        description="Headcount, leave, payroll totals, service and assets at a glance. Print it as the Board pack."
      />
      <OrganisationOverviewView data={data} organizationName={chrome.organizationName} />
    </PageShell>
  );
}
