import type { Metadata } from "next";

import {
  AssetRegisterPrintContent,
  assetRegisterMetaLines,
} from "@/src/modules/reports/components/print/asset-report-print-content";
import { getAssetRegisterReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print asset register",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  groupBy?: string;
  category?: string;
  locationId?: string;
  employeeId?: string;
  holderType?: string;
}>;

export default async function AssetRegisterPrintPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireReportAccess(findReportDefinition("asset-register")!);
  const params = await searchParams;
  const data = await getAssetRegisterReport({
    groupBy: typeof params.groupBy === "string" ? params.groupBy : undefined,
    category: typeof params.category === "string" ? params.category : undefined,
    locationId:
      typeof params.locationId === "string" ? params.locationId : undefined,
    employeeId:
      typeof params.employeeId === "string" ? params.employeeId : undefined,
    holderType:
      typeof params.holderType === "string" ? params.holderType : undefined,
  });

  return (
    <ReportPrintPage
      title="Asset register"
      metaLines={assetRegisterMetaLines(data)}
    >
      <AssetRegisterPrintContent data={data} />
    </ReportPrintPage>
  );
}
