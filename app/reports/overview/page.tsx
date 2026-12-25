import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { OrganisationOverviewView } from "@/src/modules/reports/components/organisation-overview";
import { OverviewActions } from "@/src/modules/reports/components/overview-actions";
import { getOverviewMonthsForViewer, getOverviewForViewer } from "@/src/modules/reports/data/get-viewer-reports";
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
  const [data, beside, chrome] = await Promise.all([
    getOverviewForViewer(capabilities),
    getOverviewMonthsForViewer(capabilities),
    getApplicationChrome(),
  ]);
  if (!data || !beside) notFound();
  return (
    <PageShell size="xl">
      <PageHeader
        title="Organisation overview"
        description={`As of ${formatDisplayDate(data.asOf)}, beside the month before`}
        actions={<OverviewActions />}
      />
      <OrganisationOverviewView
        data={data}
        beside={beside}
        organizationName={chrome.organizationName}
        canOpenAssets={capabilities.canAny("assets.view", "assets.manage")}
      />
    </PageShell>
  );
}
