import { todayIsoDate } from "@/src/lib/today";
import { getAssetRegisterReport } from "@/src/modules/reports/data/get-asset-reports";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { buildAssetRegisterExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("asset-register")!);

  const params = new URL(request.url).searchParams;
  const data = await getAssetRegisterReport({
    groupBy: params.get("groupBy") ?? undefined,
    category: params.get("category") ?? undefined,
    locationId: params.get("locationId") ?? undefined,
    employeeId: params.get("employeeId") ?? undefined,
    holderType: params.get("holderType") ?? undefined,
  });

  const date = todayIsoDate();
  return respondWithReportExport({
    request,
    table: buildAssetRegisterExportTable(data),
    fileNameBase: `asset-register-${date}`,
  });
}
