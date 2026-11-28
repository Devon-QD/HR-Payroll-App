import type { Metadata } from "next";

import { AssetUnassignedReportView } from "@/src/modules/reports/components/asset-unassigned-report";
import { getAssetUnassignedReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Unassigned assets",
};

export const dynamic = "force-dynamic";

export default async function AssetUnassignedReportPage() {
  await requireReportAccess(findReportDefinition("asset-unassigned")!);
  const data = await getAssetUnassignedReport();

  return <AssetUnassignedReportView data={data} />;
}
