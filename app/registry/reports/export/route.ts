import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { capabilityOn } from "@/src/modules/registry/lib/registry-rules";
import { parseExportFormat, reportXlsxResponse } from "@/src/modules/reports/lib/export-response";
import { buildRegistryExportTable } from "@/src/modules/reports/lib/summary-report-tables";
import { buildReport, reportPeriod } from "@/src/modules/registry/data/report-view";

export const dynamic = "force-dynamic";

function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** CSV or Excel of the Registry report for a period. Audited. */
export async function GET(request: Request) {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer) || !viewer.canExport || !capabilityOn(viewer.settings, "reports")) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  const { from, to } = reportPeriod(params);
  const sections = await buildReport(viewer, from, to);
  const lines = [
    ["Section", "Item", "Count", "From", "To"].map(cell).join(","),
    ...sections.flatMap((section) => section.rows.map((row) => [section.title, row.label, row.value, from, to].map(cell).join(","))),
  ];
  await recordAuditEvent(prisma, {
    ...(await getAuditRequestMetadata()),
    userId: viewer.userId,
    organizationId: viewer.organizationId,
    moduleKey: "registry",
    action: "EXPORT",
    entityType: "RegistryReport",
    description: `Exported the Registry report ${from} to ${to}`,
    newValues: { from, to },
  });
  if (parseExportFormat(request) === "xlsx") {
    return reportXlsxResponse({
      tables: [buildRegistryExportTable(sections, from, to)],
      fileNameBase: `registry-report-${from}-to-${to}`,
    });
  }
  return new NextResponse(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="registry-report-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
