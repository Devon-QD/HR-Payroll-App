import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { StartersLeaversReport } from "@/src/modules/reports/data/get-starters-leavers-report";
import {
  ReportEmptyState,
  ReportGenerateButton,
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

export function StartersLeaversReportView({
  data,
}: {
  data: StartersLeaversReport;
}) {
  const exportHref = `/reports/people/starters-leavers/export?dateFrom=${data.dateFrom}&dateTo=${data.dateTo}`;

  return (
    <ReportLayout
      title="Starters & leavers"
      description="Employees who joined or left in the selected period — net movement for workforce planning."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/people/starters-leavers", {
            dateFrom: data.dateFrom,
            dateTo: data.dateTo,
          })}
          exportHref={exportHref}
        />
      }
      filters={
        <form
          method="get"
          action="/reports/people/starters-leavers"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">From</span>
            <Input
              type="date"
              name="dateFrom"
              defaultValue={data.dateFrom}
              className="w-[11rem]"
              required
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">To</span>
            <Input
              type="date"
              name="dateTo"
              defaultValue={data.dateTo}
              className="w-[11rem]"
              required
            />
          </label>
          <ReportGenerateButton />
        </form>
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Starters", value: data.summary.starters },
          { label: "Leavers", value: data.summary.leavers },
          {
            label: "Net change",
            value:
              data.summary.net > 0
                ? `+${data.summary.net}`
                : String(data.summary.net),
          },
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState
          message="No starters or leavers in this period."
          hint="Adjust the date range above and click Generate report to refresh."
        />
      ) : (
        <ReportTable
          headers={[
            "Movement",
            "Employee",
            "Department",
            "Position",
            "Event date",
            "Status",
            "Category",
          ]}
        >
          {data.rows.map((row) => (
            <ReportTableRow
              key={`${row.movement}-${row.employeeId}-${row.eventDate}`}
            >
              <ReportTableCell>
                <Badge
                  variant={row.movement === "STARTER" ? "success" : "secondary"}
                >
                  {row.movement === "STARTER" ? "Starter" : "Leaver"}
                </Badge>
              </ReportTableCell>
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
              <ReportTableCell className="text-xs">{row.eventDate}</ReportTableCell>
              <ReportTableCell>
                {enumLabel(row.employmentStatus)}
              </ReportTableCell>
              <ReportTableCell>
                {enumLabel(row.workforceCategory)}
              </ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
