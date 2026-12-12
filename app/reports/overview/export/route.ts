import { notFound } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { getOverviewForViewer } from "@/src/modules/reports/data/get-viewer-reports";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { buildOverviewExportTables } from "@/src/modules/reports/lib/summary-report-tables";

export const dynamic = "force-dynamic";

/** Organisation overview (Board pack) as a workbook; same access as the page. */
export async function GET(request: Request) {
  const data = await getOverviewForViewer(await requireReportsHubAccess());
  if (!data) notFound();
  return respondWithReportPackExport({
    request,
    tables: buildOverviewExportTables(data),
    fileNameBase: `organisation-overview-${todayIsoDate()}`,
  });
}
