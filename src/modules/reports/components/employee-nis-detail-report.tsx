import Link from "next/link";

import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { remittanceKitHref } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";
import type { EmployeeNisDetailReport } from "@/src/modules/reports/data/get-employee-nis-detail-report";
import {
  ReportEmptyState,
  ReportGenerateButton,
  ReportLayout,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import {
  ReportTable,
  ReportTableCell,
  ReportTableRow,
} from "@/src/modules/reports/components/report-table";

export function EmployeeNisDetailReportView({
  data,
}: {
  data: EmployeeNisDetailReport;
}) {
  const exportHref = `/reports/payroll/nis-detail/export?month=${data.selectedPeriodKey}`;
  const optionKeys = [
    ...new Set([data.selectedPeriodKey, ...data.availablePeriodKeys]),
  ].sort((a, b) => b.localeCompare(a));

  return (
    <ReportLayout
      title="Employee NIS detail"
      description="Per-employee NIS breakdown from posted payslip snapshots for the selected month."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/payroll/nis-detail", {
            month: data.selectedPeriodKey,
            })}
          exportHref={exportHref}
        />
      }
      filters={
        <form
          method="get"
          action="/reports/payroll/nis-detail"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Month</span>
            <Input
              type="month"
              name="month"
              defaultValue={data.selectedPeriodKey}
              className="w-[11rem]"
              required
            />
          </label>
          <ReportGenerateButton />
          {optionKeys.length > 0 ? (
            <p className="pb-2 text-xs text-muted-foreground">
              Posted months:{" "}
              {optionKeys
                .slice(0, 6)
                .map((key) => formatPayslipPeriodLabel(key) ?? key)
                .join(", ")}
              {optionKeys.length > 6 ? "…" : ""}
            </p>
          ) : null}
        </form>
      }
    >
      <p className="mb-6 text-sm text-muted-foreground">
        Included in the{" "}
        <Link
          href={remittanceKitHref(data.selectedPeriodKey)}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          month-end remittance kit
        </Link>{" "}
        with PAYE / NIS / Health totals for filing.
      </p>
      {data.rows.length === 0 ? (
        <ReportEmptyState
          message={`No posted payslips for ${data.periodName}.`}
          hint="Choose another month above and click Generate report to refresh."
        />
      ) : (
        <ReportTable
          headers={[
            "Employee",
            "NIS #",
            "Insurable earnings",
            "Class",
            "Weeks",
            "EE NIS",
            "ER NIS",
            "Run",
          ]}
        >
          {data.rows.map((row) => (
            <ReportTableRow key={row.payslipId}>
              <ReportTableCell>
                <Link
                  href={`/payroll/employees/${row.employeeId}`}
                  className="font-medium hover:underline"
                >
                  {row.employeeName}
                </Link>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {row.employeeNumber}
                </div>
              </ReportTableCell>
              <ReportTableCell>{row.nisNumber ?? "—"}</ReportTableCell>
              <ReportTableCell>
                <MoneyAmount
                  value={row.insurableEarnings}
                  currency={row.currency}
                  size="sm"
                  align="end"
                />
              </ReportTableCell>
              <ReportTableCell>{row.nisClass ?? "—"}</ReportTableCell>
              <ReportTableCell className="tabular-nums">
                {row.contributionWeeks ?? "—"}
              </ReportTableCell>
              <ReportTableCell>
                <MoneyAmount
                  value={row.nisEmployee}
                  currency={row.currency}
                  size="sm"
                  align="end"
                />
              </ReportTableCell>
              <ReportTableCell>
                <MoneyAmount
                  value={row.nisEmployer}
                  currency={row.currency}
                  size="sm"
                  align="end"
                />
              </ReportTableCell>
              <ReportTableCell className="text-xs">{row.runNumber}</ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
