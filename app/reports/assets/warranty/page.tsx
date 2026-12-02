import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AssetWarrantyReportView } from "@/src/modules/reports/components/asset-warranty-report";
import {
  getAssetWarrantyReport,
  parseAssetWarrantyWindow,
} from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Warranty expiration",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ window?: string; holderType?: string }>;

export default async function AssetWarrantyReportPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireReportAccess(findReportDefinition("asset-warranty")!);
  const params = await searchParams;

  if (typeof params.window !== "string") {
    redirect("/reports/assets/warranty?window=all");
  }

  const window = parseAssetWarrantyWindow(params.window);
  const data = await getAssetWarrantyReport({
    window,
    holderType: typeof params.holderType === "string" ? params.holderType : undefined,
  });

  return <AssetWarrantyReportView data={data} />;
}
