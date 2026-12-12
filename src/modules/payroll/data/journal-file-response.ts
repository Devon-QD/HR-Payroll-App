import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { reportXlsxResponse } from "@/src/modules/reports/lib/export-response";
import { buildJournalExportTables } from "@/src/modules/reports/lib/summary-report-tables";
import { getPayrollJournal } from "@/src/modules/payroll/data/get-payroll-journal";
import { buildJournalFile, JOURNAL_FILE_FORMAT_LABEL, parseJournalFileFormat } from "@/src/modules/payroll/lib/accounting-export";

/** Journal file download for a month (`period`) or pay run (`run`) in the chosen `format`. Audited. */
export async function journalFileResponse(input: { userId: string; periodKey?: string | null; runId?: string | null; format?: string | null }) {
  const data = await getPayrollJournal({ periodKey: input.periodKey, runId: input.runId });
  if (!data) return new Response("Posted pay run not found", { status: 404 });
  if (data.journals.length === 0) return new Response("No posted payslips for this selection.", { status: 404 });
  if (data.journals.some((journal) => !journal.balanced)) {
    return new Response("The journal does not balance; open Reports → Payroll journal to see why.", { status: 409 });
  }
  const excel = input.format === "xlsx";
  const format = parseJournalFileFormat(input.format);
  const workbook = excel
    ? await reportXlsxResponse({
        tables: buildJournalExportTables(data),
        fileNameBase: `payroll-journal-${data.journalNumber}`,
      })
    : null;
  const body = buildJournalFile({ format, settings: data.settings, journals: data.journals, journalNumber: data.journalNumber, date: data.date, narration: data.narration });
  await recordAuditEvent(prisma, {
    userId: input.userId,
    moduleKey: "payroll",
    action: "EXPORT",
    entityType: data.scope.kind === "run" ? "PayRun" : "PayrollJournal",
    entityId: data.scope.kind === "run" ? data.scope.runId : data.scope.periodKey,
    description: `Downloaded the payroll journal for ${data.title} (${excel ? "Excel report" : JOURNAL_FILE_FORMAT_LABEL[format]}, ${data.payslipCount} payslips).`,
    newValues: { exportKind: "GL", format: excel ? "xlsx" : format, payslipCount: data.payslipCount },
    ...(await getAuditRequestMetadata()),
  });
  if (workbook) return workbook;
  const fileName = `payroll-journal-${data.journalNumber}-${format}.csv`.replace(/[^A-Za-z0-9._-]/g, "-");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
