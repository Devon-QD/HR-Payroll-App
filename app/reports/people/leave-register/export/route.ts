import {
  getLeaveRegisterReport,
  readLeaveRegisterSearch,
} from "@/src/modules/reports/data/get-leave-register-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { buildLeaveRegisterExportTables } from "@/src/modules/reports/lib/leave-register-export";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const capabilities = await requireReportAccess(findReportDefinition("leave-register")!);

  const data = await getLeaveRegisterReport(
    readLeaveRegisterSearch(new URL(request.url).searchParams),
    capabilities,
  );
  const who = data.employee ? `${data.employee.employeeNumber}-` : "";

  return respondWithReportPackExport({
    request,
    tables: buildLeaveRegisterExportTables(data),
    fileNameBase: `leave-register-${who}${data.period.from}-to-${data.period.to}`,
  });
}
