import { todayIsoDate } from "@/src/lib/today";
import { getContractTypeMixReport } from "@/src/modules/reports/data/get-contract-type-mix-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildContractTypeMixExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("contract-type-mix")!);
  const data = await getContractTypeMixReport();
  const date = todayIsoDate();

  return respondWithReportExport({
    request,
    table: buildContractTypeMixExportTable(data),
    fileNameBase: `contract-type-mix-${date}`,
  });
}
