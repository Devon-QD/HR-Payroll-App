import Link from "next/link";

import { formatDisplayDate } from "@/src/lib/format";
import { FilterBar } from "@/src/components/app/collection";
import { outstandingRows, overviewQuery, type OverviewPage } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";

/** On screen only. The print and the download hold every line. */
const SHOWN = 300;

export function LifecycleOutstandingReportView({ page }: { page: OverviewPage }) {
  const rows = outstandingRows(page.people);
  const query = overviewQuery(page.filters);
  return (
    <ReportLayout
      title="Outstanding lifecycle requirements"
      description="What is still open for people who are joining, working, changing jobs or leaving."
      actions={<ReportOverflowActions printHref={reportPrintHref(`/reports/people/lifecycle${query}`)} exportHref={`/reports/people/lifecycle/export${query}`} />}
    >
      <FilterBar searchPlaceholder="Search name or number" basePath="/reports/people/lifecycle" values={page.filters} fields={page.fields.filter((f) => f.options.length).map((f) => ({ ...f, type: "checkbox" as const }))} />
      <ReportSummaryGrid items={[{ label: "People", value: new Set(rows.map((r) => r.employeeId)).size }, { label: "Open items", value: rows.length }, { label: "Overdue", value: rows.filter((r) => r.overdue).length }]} />
      {rows.length === 0 ? <ReportEmptyState message="Nothing is outstanding here." /> : (
        <>
          <ReportTable headers={["Employee", "Department", "Stage", "What is open", "Who", "Due"]}>
            {rows.slice(0, SHOWN).map((r) => (
              <ReportTableRow key={r.key}>
                <ReportTableCell><Link prefetch={false} href={`/people/employees/${r.employeeId}/lifecycle`} className="font-medium hover:underline">{r.name}</Link><div className="mt-0.5 text-xs text-muted-foreground">{r.number}</div></ReportTableCell>
                <ReportTableCell>{r.department || "—"}</ReportTableCell>
                <ReportTableCell>{r.stage}</ReportTableCell>
                <ReportTableCell><Link prefetch={false} href={r.href} className="hover:underline">{r.label}</Link>{r.detail ? <div className="mt-0.5 text-xs text-muted-foreground">{r.detail}</div> : null}</ReportTableCell>
                <ReportTableCell>{r.who || "—"}</ReportTableCell>
                <ReportTableCell>{r.due ? `${formatDisplayDate(r.due)}${r.overdue ? " (overdue)" : ""}` : "—"}</ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
          {rows.length > SHOWN ? <p className="mt-3 text-sm text-muted-foreground">Showing the first {SHOWN} of {rows.length}. Print and Download Excel have them all.</p> : null}
        </>
      )}
    </ReportLayout>
  );
}
