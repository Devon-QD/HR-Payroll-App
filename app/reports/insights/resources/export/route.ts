import { notFound } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getResourceInsightsForViewer } from "@/src/modules/reports/data/get-resource-insights";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { parseInsightPeriod } from "@/src/modules/reports/lib/insights-story";
import { buildResourceInsightsExportTables } from "@/src/modules/reports/lib/resource-insights-export";

export const dynamic = "force-dynamic";

/** Assets and stock insights as a workbook, for the period on the page; same access as the page. */
export async function GET(request: Request) {
  await requireReportsHubAccess();
  if (!(await isFeatureEnabled("assets"))) notFound();
  const period = parseInsightPeriod(new URL(request.url).searchParams.get("period"));
  const view = await getResourceInsightsForViewer(period);
  if (!view) notFound();
  return respondWithReportPackExport({
    request,
    tables: buildResourceInsightsExportTables(view),
    fileNameBase: `assets-stock-insights-${period === "12m" ? "" : `${period}-`}${todayIsoDate()}`,
  });
}
