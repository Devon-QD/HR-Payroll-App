import { todayIsoDate } from "@/src/lib/today";
import { getLifecycleOverviewPage, outstandingRows } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { buildLifecycleOutstandingExportTable } from "@/src/modules/reports/lib/report-export-builders";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const viewer = await requireReportAccess(findReportDefinition("lifecycle-outstanding")!);
  const page = await getLifecycleOverviewPage(viewer, Object.fromEntries(new URL(request.url).searchParams));
  return respondWithReportExport({ request, table: buildLifecycleOutstandingExportTable(outstandingRows(page.people)), fileNameBase: `lifecycle-outstanding-${todayIsoDate()}` });
}
