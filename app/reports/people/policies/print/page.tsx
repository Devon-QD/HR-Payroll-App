import type { Metadata } from "next";

import { formatDisplayDate } from "@/src/lib/format";
import { ReportPrintEmptyState, ReportPrintTable, ReportPrintTableCell, ReportPrintTableRow } from "@/src/modules/reports/components/report-print-table";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { getPolicyCompliance } from "@/src/modules/signoff/data/get-policy-compliance";

export const metadata: Metadata = { title: "Print policy acknowledgements" };
export const dynamic = "force-dynamic";

export default async function PolicyReportPrintPage({ searchParams }: { searchParams: Promise<{ policy?: string; show?: string }> }) {
  await requireReportAccess(findReportDefinition("policy-compliance")!);
  const report = await getPolicyCompliance(await searchParams);
  return (
    <ReportPrintPage title="Policy acknowledgements" metaLines={[report.policies.find((p) => p.id === report.policyId)?.title ?? "All policies", report.show === "outstanding" ? "Still to do" : "Everyone asked"]}>
      {report.rows.length === 0 ? <ReportPrintEmptyState message="Nothing to show." /> : (
        <ReportPrintTable headers={["Employee", "Department", "Policy", "Status", "Finish by", "Last done"]}>
          {report.rows.map((r) => (
            <ReportPrintTableRow key={r.key}>
              <ReportPrintTableCell>{r.name} · {r.employeeNumber}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.department ?? "—"}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.policy}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.status}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.due ? formatDisplayDate(r.due) : "—"}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.doneOn ? `Version ${r.doneVersion} · ${formatDisplayDate(r.doneOn)}` : "—"}</ReportPrintTableCell>
            </ReportPrintTableRow>
          ))}
        </ReportPrintTable>
      )}
    </ReportPrintPage>
  );
}
