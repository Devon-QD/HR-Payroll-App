import { getAssetLifetimes } from "@/src/modules/reports/data/get-asset-lifetimes";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { buildAssetLifetimesExportTables } from "@/src/modules/reports/lib/asset-lifetimes-export";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("asset-lifetimes")!);
  return respondWithReportPackExport({ request, tables: buildAssetLifetimesExportTables(await getAssetLifetimes()), fileNameBase: "how-long-things-last" });
}
