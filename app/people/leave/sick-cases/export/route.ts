import { todayIsoDate } from "@/src/lib/today";
import { loadSickRegisterPage } from "@/src/modules/hr/data/sick-register-page";
import { buildSickRegisterExportTable } from "@/src/modules/hr/lib/sick-register-export";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const data = await loadSickRegisterPage(params);
  return respondWithReportExport({
    request,
    table: buildSickRegisterExportTable(data.rows, data.metadata),
    fileNameBase: `sick-leave-cases-${data.tab}-${todayIsoDate()}`,
  });
}
