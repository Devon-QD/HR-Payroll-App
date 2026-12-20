import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadSickLeaveReport } from "@/src/modules/hr/data/sick-register-page";
import { buildSickLeaveSummaryTables } from "@/src/modules/hr/lib/sick-register-export";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("sick-leave")!);
  const data = await loadSickLeaveReport(await requireSessionOrganizationId(), Object.fromEntries(new URL(request.url).searchParams));
  return respondWithReportPackExport({
    request,
    tables: buildSickLeaveSummaryTables(data.summary, data.metadata),
    fileNameBase: `sick-leave-${data.summary.from}-to-${data.summary.to}`,
  });
}
