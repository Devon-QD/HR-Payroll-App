import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";
import { buildTd4ExportTable } from "@/src/modules/reports/lib/summary-report-tables";

export const dynamic = "force-dynamic";

/** TD4 annual return as an Excel report for checking. Audited like the e-Tax file. */
export async function GET(request: Request) {
  const capabilities = await requirePayrollViewAccess();
  const year = resolveTd4Year(new URL(request.url).searchParams.get("year"));
  const data = await getTd4AnnualReturn(year);
  const response = await reportXlsxResponse({
    tables: [buildTd4ExportTable(data)],
    fileNameBase: `td4-annual-return-${year}`,
  });
  await recordAuditEvent(prisma, {
    userId: capabilities.userId,
    moduleKey: "payroll",
    action: "EXPORT",
    entityType: "Td4AnnualReturn",
    entityId: String(year),
    description: `Downloaded the ${year} TD4 annual return as Excel (${data.records.length} employees).`,
    ...(await getAuditRequestMetadata()),
  });
  return response;
}
