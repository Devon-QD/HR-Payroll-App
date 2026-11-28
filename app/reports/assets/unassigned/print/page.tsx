import type { Metadata } from "next";

import { AssetUnassignedPrintContent } from "@/src/modules/reports/components/print/asset-report-print-content";
import { getAssetUnassignedReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print unassigned assets",
};

export const dynamic = "force-dynamic";

export default async function AssetUnassignedPrintPage() {
  await requireReportAccess(findReportDefinition("asset-unassigned")!);
  const data = await getAssetUnassignedReport();

  return (
    <ReportPrintPage title="Unassigned assets">
      <AssetUnassignedPrintContent data={data} />
    </ReportPrintPage>
  );
}
