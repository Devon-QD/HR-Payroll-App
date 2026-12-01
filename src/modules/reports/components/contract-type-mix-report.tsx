import Link from "next/link";

import { humanizeEnum } from "@/src/lib/format";
import type { ContractTypeMixReport } from "@/src/modules/reports/data/get-contract-type-mix-report";
import {
  ReportEmptyState,
  ReportLayout,
  ReportSummaryGrid,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import {
  ReportTable,
  ReportTableCell,
  ReportTableRow,
} from "@/src/modules/reports/components/report-table";

export function ContractTypeMixReportView({
  data,
}: {
  data: ContractTypeMixReport;
}) {
  return (
    <ReportLayout
      title="Contract type mix"
      description="Distribution of current employment contracts by type — permanent, fixed-term, temporary, and other arrangements."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/people/contract-type-mix")}
          exportHref="/reports/people/contract-type-mix/export"
        />
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Current contracts", value: data.summary.total },
          { label: "Types in use", value: data.summary.typesInUse },
          { label: "FTE", value: data.summary.fte },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState message="No current contracts found." />
      ) : (
        <div className="space-y-6 sm:space-y-8">
          <section className="space-y-3">
            <h2 className="text-sm font-medium">Mix by type</h2>
            <ReportTable
              headers={["Contract type", "Count", "% of mix", "FTE"]}
            >
              {data.byType.map((row) => (
                <ReportTableRow key={row.contractType}>
                  <ReportTableCell className="font-medium">
                    {row.label}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.count}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.percent}%
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.fte}
                  </ReportTableCell>
                </ReportTableRow>
              ))}
            </ReportTable>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-medium">Current contracts</h2>
            <ReportTable
              headers={[
                "Employee",
                "Department",
                "Job title",
                "Type",
                "Status",
                "Start",
                "End",
                "FTE",
              ]}
            >
              {data.rows.map((row) => (
                <ReportTableRow key={row.contractId}>
                  <ReportTableCell>
                    <Link
                      href={`/people/employees/${row.employeeId}`}
                      className="font-medium hover:underline"
                    >
                      {row.displayName}
                    </Link>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {row.employeeNumber}
                    </div>
                  </ReportTableCell>
                  <ReportTableCell>{row.departmentName ?? "—"}</ReportTableCell>
                  <ReportTableCell>{row.jobTitle}</ReportTableCell>
                  <ReportTableCell>{row.contractTypeLabel}</ReportTableCell>
                  <ReportTableCell>{humanizeEnum(row.status)}</ReportTableCell>
                  <ReportTableCell className="text-xs">
                    {row.startDate}
                  </ReportTableCell>
                  <ReportTableCell className="text-xs">
                    {row.endDate ?? "—"}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.fte ?? "—"}
                  </ReportTableCell>
                </ReportTableRow>
              ))}
            </ReportTable>
          </section>
        </div>
      )}
    </ReportLayout>
  );
}
