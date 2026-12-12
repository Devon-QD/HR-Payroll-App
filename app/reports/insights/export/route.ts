import { notFound } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { getInsightsForViewer } from "@/src/modules/reports/data/get-viewer-reports";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { buildInsightsExportTables } from "@/src/modules/reports/lib/summary-report-tables";

export const dynamic = "force-dynamic";

/** People and payroll insights as a workbook; same access as the page. */
export async function GET(request: Request) {
  const data = await getInsightsForViewer(await requireReportsHubAccess());
  if (!data) notFound();
  return respondWithReportPackExport({
    request,
    tables: buildInsightsExportTables(data),
    fileNameBase: `people-payroll-insights-${todayIsoDate()}`,
  });
}
