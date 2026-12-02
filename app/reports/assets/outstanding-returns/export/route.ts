import { todayIsoDate } from "@/src/lib/today";
import { getAssetOutstandingReturnsReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildAssetOutstandingReturnsExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("asset-outstanding-returns")!);
  const data = await getAssetOutstandingReturnsReport({
    holderType: new URL(request.url).searchParams.get("holderType") ?? undefined,
  });
  const date = todayIsoDate();

  return respondWithReportExport({
    request,
    table: buildAssetOutstandingReturnsExportTable(data),
    fileNameBase: `asset-outstanding-returns-${date}`,
  });
}
