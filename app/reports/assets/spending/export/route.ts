import { getResourceSpendingReport } from "@/src/modules/reports/data/get-resource-spending";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { buildResourceSpendingExportTable } from "@/src/modules/reports/lib/resource-spending-export";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("resource-spending")!);
  const period = parseSpendingPeriod(new URL(request.url).searchParams.get("period"));
  const data = await getResourceSpendingReport(period);
  return respondWithReportExport({ request, table: buildResourceSpendingExportTable(data), fileNameBase: `resource-spending-${period}` });
}
