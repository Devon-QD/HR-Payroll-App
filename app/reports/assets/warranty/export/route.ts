import { getAssetWarrantyReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildAssetWarrantyExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("asset-warranty")!);

  const searchParams = new URL(request.url).searchParams;
  const window = searchParams.get("window") ?? undefined;
  const data = await getAssetWarrantyReport({
    window,
    holderType: searchParams.get("holderType") ?? undefined,
  });

  return respondWithReportExport({
    request,
    table: buildAssetWarrantyExportTable(data),
    fileNameBase:
      data.window === "all"
        ? "asset-warranty-all"
        : `asset-warranty-${data.window}`,
  });
}
