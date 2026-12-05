import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getTd4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { buildTd4EtaxFile, buildTd4MergeFile } from "@/src/modules/payroll/lib/td4";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";

/** TD4 files: `kind=etax` (e-Tax upload, no header) or `kind=merge` (IRD Word template). */
export async function td4FileResponse(request: Request, kind: "etax" | "merge") {
  const capabilities = await requirePayrollViewAccess();
  const url = new URL(request.url);
  const year = resolveTd4Year(url.searchParams.get("year"));
  const rounding = url.searchParams.get("rounding") === "dollars" ? "dollars" : "cents";
  const data = await getTd4AnnualReturn(year);
  const body = kind === "etax" ? buildTd4EtaxFile(data.records, rounding) : buildTd4MergeFile(data.records);
  const fileName = kind === "etax" ? `TD4-supplementary-${year}.csv` : `TD4-mail-merge-${year}.csv`;
  await recordAuditEvent(prisma, {
    userId: capabilities.userId,
    moduleKey: "payroll",
    action: "EXPORT",
    entityType: "Td4AnnualReturn",
    entityId: String(year),
    description: `Downloaded the ${year} TD4 ${kind === "etax" ? "e-Tax file" : "mail-merge file"} (${data.records.length} employees).`,
    ...(await getAuditRequestMetadata()),
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
