import type { Metadata } from "next";

import { AssetRegisterReportView } from "@/src/modules/reports/components/asset-register-report";
import { getAssetRegisterReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Asset register",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  groupBy?: string;
  category?: string;
  locationId?: string;
  employeeId?: string;
  holderType?: string;
}>;

export default async function AssetRegisterReportPage({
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

  return <AssetRegisterReportView data={data} />;
}
