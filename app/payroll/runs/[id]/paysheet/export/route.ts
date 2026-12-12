import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  getPayRunPaysheet,
  getPayRunPaysheetWorkbookData,
  type PayRunPaysheetData,
} from "@/src/modules/payroll/data/get-pay-run-paysheet";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import {
  buildPayRunPaysheetXlsx,
  payRunPaysheetXlsxFileName,
} from "@/src/modules/payroll/lib/paysheet-xlsx-export";
import {
  parseExportFormat,
  respondWithReportExport,
} from "@/src/modules/reports/lib/export-response";
import { getCorporateReportBranding } from "@/src/modules/reports/data/get-corporate-report-branding";
import { buildPayRunPaysheetExportTable } from "@/src/modules/reports/lib/report-export-builders";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function userName(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  });
  return user ? `${user.firstName} ${user.lastName}`.trim() || null : null;
}

/** Who downloaded which register. Counts only, never names or amounts. */
async function recordExport(
  userId: string,
  data: PayRunPaysheetData,
  format: "csv" | "xlsx",
) {
  const metadata = await getAuditRequestMetadata();
  await prisma.auditEvent.create({
    data: {
      userId,
      organizationId: data.organizationId,
      moduleKey: "payroll",
      action: "EXPORT",
      entityType: "PayRun",
      entityId: data.payRunId,
      description: `Exported payroll register ${format === "xlsx" ? "Excel" : "CSV"} for pay run ${data.runNumber} (${data.includedCount} employee${data.includedCount === 1 ? "" : "s"}).`,
      newValues: {
        exportKind: "PAYROLL_REGISTER",
        format,
        schemaVersion: 1,
        includedCount: data.includedCount,
        excludedCount: data.excludedCount,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });
}

export async function GET(request: Request, context: RouteContext) {
  const capabilities = await requirePayrollViewAccess();
  const { id } = await context.params;
  const format = parseExportFormat(request);

  if (format === "xlsx") {
    const workbookData = await getPayRunPaysheetWorkbookData(id, {
      actorUserId: capabilities.userId,
    });

    if (!workbookData) {
      notFound();
    }

    const buffer = await buildPayRunPaysheetXlsx(
      workbookData,
      await getCorporateReportBranding(workbookData.organizationId),
      { generatedBy: await userName(capabilities.userId) },
    );
    await recordExport(capabilities.userId, workbookData, "xlsx");
    const fileName = payRunPaysheetXlsxFileName(workbookData);

    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
      },
    });
  }

  const data = await getPayRunPaysheet(id, {
    actorUserId: capabilities.userId,
  });

  if (!data) {
    notFound();
  }

  await recordExport(capabilities.userId, data, "csv");
  return respondWithReportExport({
    request,
    table: buildPayRunPaysheetExportTable(data),
    fileNameBase: `payroll-register-${data.runNumber}-${data.periodKey}`,
    organizationName: data.organizationName,
  });
}
