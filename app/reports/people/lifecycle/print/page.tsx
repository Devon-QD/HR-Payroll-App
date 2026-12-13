import type { Metadata } from "next";

import { formatDisplayDate } from "@/src/lib/format";
import { filterLines, getLifecycleOverviewPage, outstandingRows } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { ReportPrintEmptyState, ReportPrintTable, ReportPrintTableCell, ReportPrintTableRow } from "@/src/modules/reports/components/report-print-table";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print outstanding lifecycle requirements" };
export const dynamic = "force-dynamic";

export default async function LifecycleReportPrintPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireReportAccess(findReportDefinition("lifecycle-outstanding")!);
  const page = await getLifecycleOverviewPage(viewer, await searchParams);
  const rows = outstandingRows(page.people);
  return (
    <ReportPrintPage title="Outstanding lifecycle requirements" metaLines={filterLines(page).length ? filterLines(page) : ["Everyone"]} wide>
      {rows.length === 0 ? <ReportPrintEmptyState message="Nothing is outstanding here." /> : (
        <ReportPrintTable headers={["Employee", "Department", "Stage", "What is open", "Who", "Due"]}>
          {rows.map((r) => (
            <ReportPrintTableRow key={r.key}>
              <ReportPrintTableCell>{r.name} · {r.number}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.department || "—"}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.stage}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.label}{r.detail ? `: ${r.detail}` : ""}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.who || "—"}</ReportPrintTableCell>
              <ReportPrintTableCell>{r.due ? `${formatDisplayDate(r.due)}${r.overdue ? " (overdue)" : ""}` : "—"}</ReportPrintTableCell>
            </ReportPrintTableRow>
          ))}
        </ReportPrintTable>
      )}
    </ReportPrintPage>
  );
}
