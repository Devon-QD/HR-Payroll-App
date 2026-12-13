import { todayIsoDate } from "@/src/lib/today";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { buildPolicyComplianceExportTable } from "@/src/modules/reports/lib/report-export-builders";
import { getPolicyCompliance } from "@/src/modules/signoff/data/get-policy-compliance";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("policy-compliance")!);
  const query = new URL(request.url).searchParams;
  const report = await getPolicyCompliance({ policy: query.get("policy") ?? undefined, show: query.get("show") ?? undefined });
  return respondWithReportExport({ request, table: buildPolicyComplianceExportTable(report.rows), fileNameBase: `policy-acknowledgements-${todayIsoDate()}` });
}
