import type { Metadata } from "next";
import { redirect } from "next/navigation";

import {
  AssetWarrantyPrintContent,
  assetWarrantyMetaLines,
} from "@/src/modules/reports/components/print/asset-report-print-content";
import {
  getAssetWarrantyReport,
  parseAssetWarrantyWindow,
} from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print warranty expiration",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ window?: string; holderType?: string }>;

export default async function AssetWarrantyPrintPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireReportAccess(findReportDefinition("asset-warranty")!);
  const params = await searchParams;

  if (typeof params.window !== "string") {
    redirect("/reports/assets/warranty/print?window=all");
  }

  const data = await getAssetWarrantyReport({
    window: parseAssetWarrantyWindow(params.window),
    holderType: typeof params.holderType === "string" ? params.holderType : undefined,
  });

  return (
    <ReportPrintPage
      title="Warranty expiration"
      metaLines={assetWarrantyMetaLines(data)}
    >
      <AssetWarrantyPrintContent data={data} />
    </ReportPrintPage>
  );
}
