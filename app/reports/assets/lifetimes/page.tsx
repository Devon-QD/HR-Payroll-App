import type { Metadata } from "next";

import { AssetLifetimesReportView } from "@/src/modules/reports/components/asset-lifetimes-report";
import { getAssetLifetimes } from "@/src/modules/reports/data/get-asset-lifetimes";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "How long things last" };
export const dynamic = "force-dynamic";

export default async function AssetLifetimesPage() {
  await requireReportAccess(findReportDefinition("asset-lifetimes")!);
  return <AssetLifetimesReportView data={await getAssetLifetimes()} />;
}
