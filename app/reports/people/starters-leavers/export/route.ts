import { getStartersLeaversReport } from "@/src/modules/reports/data/get-starters-leavers-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildStartersLeaversExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("starters-leavers")!);
  const url = new URL(request.url);
  const data = await getStartersLeaversReport({
    dateFrom: url.searchParams.get("dateFrom") ?? undefined,
    dateTo: url.searchParams.get("dateTo") ?? undefined,
  });

  return respondWithReportExport({
    request,
    table: buildStartersLeaversExportTable(data),
    fileNameBase: `starters-leavers-${data.dateFrom}-to-${data.dateTo}`,
  });
}
