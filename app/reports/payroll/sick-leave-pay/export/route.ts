import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getSickLeavePay } from "@/src/modules/hr/data/get-sick-case-register";
import { buildSickLeavePayExportTable } from "@/src/modules/hr/lib/sick-register-export";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("sick-leave-pay")!);
  const today = todayIsoDate();
  const rows = await getSickLeavePay(await requireSessionOrganizationId(), today);
  return respondWithReportExport({
    request,
    table: buildSickLeavePayExportTable(rows, [{ label: "As at", value: today }]),
    fileNameBase: `sick-leave-pay-${today}`,
  });
}
