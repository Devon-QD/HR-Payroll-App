import type { Metadata } from "next";

import { AssetOutstandingReturnsReportView } from "@/src/modules/reports/components/asset-outstanding-returns-report";
import { getAssetOutstandingReturnsReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Outstanding returns",
};

export const dynamic = "force-dynamic";

export default async function AssetOutstandingReturnsReportPage() {
  await requireReportAccess(findReportDefinition("asset-outstanding-returns")!);
  const data = await getAssetOutstandingReturnsReport();

  return <AssetOutstandingReturnsReportView data={data} />;
}
