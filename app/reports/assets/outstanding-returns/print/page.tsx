import type { Metadata } from "next";

import { AssetOutstandingReturnsPrintContent } from "@/src/modules/reports/components/print/asset-report-print-content";
import { getAssetOutstandingReturnsReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print outstanding returns",
};

export const dynamic = "force-dynamic";

export default async function AssetOutstandingReturnsPrintPage() {
  await requireReportAccess(findReportDefinition("asset-outstanding-returns")!);
  const data = await getAssetOutstandingReturnsReport();

  return (
    <ReportPrintPage title="Outstanding returns">
      <AssetOutstandingReturnsPrintContent data={data} />
    </ReportPrintPage>
  );
}
