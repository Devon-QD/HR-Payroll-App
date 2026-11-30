import Link from "next/link";

import type { HeadcountReport } from "@/src/modules/reports/data/get-headcount-report";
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

function enumLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function HeadcountReportView({ data }: { data: HeadcountReport }) {
  return (
    <ReportLayout
      title="Headcount"
      description="Current workforce snapshot by department, status, and category — non-archived employees who are active, on leave, or suspended."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/people/headcount")}
          exportHref="/reports/people/headcount/export"
        />
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Headcount", value: data.summary.total },
          { label: "Active", value: data.summary.active },
          { label: "On leave", value: data.summary.onLeave },
          { label: "Suspended", value: data.summary.suspended },
          { label: "FTE", value: data.summary.fte },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState message="No employees in headcount." />
      ) : (
        <div className="space-y-6 sm:space-y-8">
          <section className="space-y-3">
            <h2 className="text-sm font-medium">By department</h2>
            <ReportTable
              headers={[
                "Department",
                "Headcount",
                "Active",
                "On leave",
                "Suspended",
                "FTE",
              ]}
            >
              {data.byDepartment.map((row) => (
                <ReportTableRow
                  key={row.departmentId ?? row.departmentName}
                >
                  <ReportTableCell className="font-medium">
                    {row.departmentName}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.count}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.active}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.onLeave}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.suspended}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.fte}
                  </ReportTableCell>
                </ReportTableRow>
              ))}
            </ReportTable>
          </section>

          <section className="grid gap-8 md:grid-cols-2">
            <div className="space-y-3">
              <h2 className="text-sm font-medium">By workforce category</h2>
              <ReportTable headers={["Category", "Count"]}>
                {data.byWorkforceCategory.map((row) => (
                  <ReportTableRow key={row.key}>
                    <ReportTableCell>{row.label}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">
                      {row.count}
                    </ReportTableCell>
                  </ReportTableRow>
                ))}
              </ReportTable>
            </div>
            <div className="space-y-3">
              <h2 className="text-sm font-medium">By employment status</h2>
              <ReportTable headers={["Status", "Count"]}>
                {data.byEmploymentStatus.map((row) => (
                  <ReportTableRow key={row.key}>
                    <ReportTableCell>{row.label}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">
                      {row.count}
                    </ReportTableCell>
                  </ReportTableRow>
                ))}
              </ReportTable>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-medium">Employees</h2>
            <ReportTable
              headers={[
                "Employee",
                "Department",
                "Position",
                "Status",
                "Category",
                "Contract",
                "FTE",
                "Hired",
              ]}
            >
              {data.rows.map((row) => (
                <ReportTableRow key={row.employeeId}>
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
                  <ReportTableCell>{row.positionTitle ?? "—"}</ReportTableCell>
                  <ReportTableCell>
                    {enumLabel(row.employmentStatus)}
                  </ReportTableCell>
                  <ReportTableCell>
                    {enumLabel(row.workforceCategory)}
                  </ReportTableCell>
                  <ReportTableCell>
                    {row.contractType
                      ? enumLabel(row.contractType)
                      : "—"}
                  </ReportTableCell>
                  <ReportTableCell className="tabular-nums">
                    {row.fte ?? "—"}
                  </ReportTableCell>
                  <ReportTableCell className="text-xs text-muted-foreground">
                    {row.hireDate}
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
