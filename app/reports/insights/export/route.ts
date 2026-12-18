import { notFound } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { getInsightsForViewer } from "@/src/modules/reports/data/get-viewer-reports";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { parseInsightPeriod } from "@/src/modules/reports/lib/insights-story";
import { buildInsightsExportTables } from "@/src/modules/reports/lib/summary-report-tables";

export const dynamic = "force-dynamic";

/** People and payroll insights as a workbook, for the period on the page; same access as the page. */
export async function GET(request: Request) {
  const period = parseInsightPeriod(new URL(request.url).searchParams.get("period"));
  const view = await getInsightsForViewer(await requireReportsHubAccess(), period);
  if (!view) notFound();
  return respondWithReportPackExport({
    request,
    tables: buildInsightsExportTables(view),
    fileNameBase: `people-payroll-insights-${period === "12m" ? "" : `${period}-`}${todayIsoDate()}`,
  });
}
