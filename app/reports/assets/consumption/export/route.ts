import { getStockConsumptionReport, parseConsumptionBy } from "@/src/modules/reports/data/get-stock-consumption";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { buildStockConsumptionExportTable } from "@/src/modules/reports/lib/stock-consumption-export";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("stock-consumption")!);
  const params = new URL(request.url).searchParams;
  const data = await getStockConsumptionReport(parseSpendingPeriod(params.get("period")), parseConsumptionBy(params.get("by")));
  return respondWithReportExport({ request, table: buildStockConsumptionExportTable(data), fileNameBase: `stock-consumption-${data.period}-by-${data.by}` });
}
