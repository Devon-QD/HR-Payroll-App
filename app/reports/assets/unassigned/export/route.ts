import { todayIsoDate } from "@/src/lib/today";
import { getAssetUnassignedReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildAssetUnassignedExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("asset-unassigned")!);
  const data = await getAssetUnassignedReport();
  const date = todayIsoDate();

  return respondWithReportExport({
    request,
    table: buildAssetUnassignedExportTable(data),
    fileNameBase: `asset-unassigned-${date}`,
  });
}
