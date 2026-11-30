import { todayIsoDate } from "@/src/lib/today";
import { getHeadcountReport } from "@/src/modules/reports/data/get-headcount-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildHeadcountExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("headcount")!);
  const data = await getHeadcountReport();
  const date = todayIsoDate();

  return respondWithReportExport({
    request,
    table: buildHeadcountExportTable(data),
    fileNameBase: `headcount-${date}`,
  });
}
