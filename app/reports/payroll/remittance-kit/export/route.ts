import { getStatutoryRemittanceKit } from "@/src/modules/payroll/data/get-statutory-remittance-kit";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { buildStatutoryRemittanceKitExportTables } from "@/src/modules/reports/lib/report-export-builders";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const capabilities = await requireReportAccess(
    findReportDefinition("statutory-remittance-kit")!,
  );

  const month = new URL(request.url).searchParams.get("month") ?? undefined;
  const data = await getStatutoryRemittanceKit({
    periodKey: typeof month === "string" ? month : undefined,
    actorUserId: capabilities.userId,
  });

  return respondWithReportPackExport({
    request,
    tables: buildStatutoryRemittanceKitExportTables(data),
    fileNameBase: `remittance-kit-${data.selectedPeriodKey}`,
  });
}
