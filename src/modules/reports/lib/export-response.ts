import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getCorporateReportBranding } from "@/src/modules/reports/data/get-corporate-report-branding";
import { csvDownloadResponse } from "@/src/modules/reports/lib/csv";
import {
  buildStyledReportXlsx,
  sanitizeReportFileName,
} from "@/src/modules/reports/lib/export-xlsx";
import {
  reportTableToCsvMatrix,
  type ReportExportTable,
} from "@/src/modules/reports/lib/report-export-table";

export type ReportExportFormat = "csv" | "xlsx";

export function parseExportFormat(request: Request): ReportExportFormat {
  const format = new URL(request.url).searchParams.get("format");
  return format === "xlsx" ? "xlsx" : "csv";
}

/** Excel download in the corporate style, branded and signed by the signed-in user. */
export async function reportXlsxResponse(input: {
  tables: ReportExportTable[];
  fileNameBase: string;
}): Promise<Response> {
  const user = await getCurrentUser();
  const buffer = await buildStyledReportXlsx({
    tables: input.tables,
    branding: user?.organizationId
      ? await getCorporateReportBranding(user.organizationId)
      : null,
    generatedBy: user ? `${user.firstName} ${user.lastName}`.trim() : null,
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${sanitizeReportFileName(input.fileNameBase)}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

/**
 * Pack export: CSV uses the first table; XLSX writes every table as a sheet.
 */
export async function respondWithReportPackExport(input: {
  request: Request;
  tables: ReportExportTable[];
  fileNameBase: string;
}): Promise<Response> {
  const [first] = input.tables;
  if (!first) {
    throw new Error("At least one report table is required.");
  }
  if (parseExportFormat(input.request) === "xlsx") {
    return reportXlsxResponse(input);
  }

  const { headers, rows } = reportTableToCsvMatrix(first);
  return csvDownloadResponse(
    `${sanitizeReportFileName(input.fileNameBase)}.csv`,
    headers,
    rows,
  );
}

/** Convenience when both formats share identical tabular content. */
export async function respondWithReportExport(input: {
  request: Request;
  table: ReportExportTable;
  fileNameBase: string;
}): Promise<Response> {
  return respondWithReportPackExport({ ...input, tables: [input.table] });
}
