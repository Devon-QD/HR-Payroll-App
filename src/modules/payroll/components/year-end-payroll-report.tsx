import { CalendarDays } from "lucide-react";

import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { YearEndEmployeeSummary } from "@/src/modules/payroll/data/get-year-end-payroll-summary";
import {
  ReportEmptyState,
  ReportGenerateButton,
  ReportLayout,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";

export function YearEndPayrollReport({
  year,
  rows,
}: {
  year: number;
  rows: YearEndEmployeeSummary[];
}) {
  return (
    <ReportLayout
      title="Year-end summaries"
      description="Printable annual employee totals from posted payslips only. For the TD4 file, certificates and the TD4 Summary, use Reports → TD4 and annual return."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/payroll/year-end", {
            year: String(year),
            })}
          exportHref={`/reports/payroll/year-end/export?year=${year}`}
        />
      }
      filters={
        <form
          method="get"
          action="/reports/payroll/year-end"
          className="flex flex-wrap items-end gap-3 print:hidden"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Tax year</span>
            <Input
              type="number"
              name="year"
              min="2000"
              max="2100"
              defaultValue={year}
              className="w-[8rem]"
              required
            />
          </label>
          <ReportGenerateButton />
          <span className="pb-2 text-xs text-muted-foreground">
            Open Print for a clean document layout.
          </span>
        </form>
      }
    >
      <section>
        <div className="mb-4 flex items-center gap-2">
          <CalendarDays className="size-4 text-muted-foreground" />
          <SectionHeading>{year} employee summaries</SectionHeading>
        </div>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[52rem] text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Employee</th>
                <th className="py-2 pr-3 text-right font-medium">Gross</th>
                <th className="py-2 pr-3 text-right font-medium">PAYE</th>
                <th className="py-2 pr-3 text-right font-medium">NIS</th>
                <th className="py-2 pr-3 text-right font-medium">Health</th>
                <th className="py-2 pr-3 text-right font-medium">Deductions</th>
                <th className="py-2 text-right font-medium">Net</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.employeeId}-${row.currency}`}
                  className="border-b border-border/50"
                >
                  <td className="py-2 pr-3">
                    <p className="font-medium">{row.employeeName}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.employeeNumber} · {row.currency}
                    </p>
                  </td>
                  <td data-label="Gross" className="py-2 pr-3 text-right">
                    <MoneyAmount
                      value={row.grossPay}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="PAYE" className="py-2 pr-3 text-right">
                    <MoneyAmount
                      value={row.paye}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="NIS" className="py-2 pr-3 text-right">
                    <MoneyAmount
                      value={row.nisEmployee}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="Health" className="py-2 pr-3 text-right">
                    <MoneyAmount
                      value={row.healthSurcharge}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="Deductions" className="py-2 pr-3 text-right">
                    <MoneyAmount
                      value={row.totalDeductions}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="Net" className="py-2 text-right">
                    <MoneyAmount
                      value={row.netPay}
                      currency={row.currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <ReportEmptyState
            message={`No posted payslips found for ${year}.`}
            hint="Choose another tax year above and click Generate report to refresh."
          />
        ) : null}
      </section>
    </ReportLayout>
  );
}
