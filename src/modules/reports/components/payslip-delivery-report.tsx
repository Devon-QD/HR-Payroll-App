import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import type { PayslipDeliveryReport } from "@/src/modules/reports/data/get-payslip-delivery-report";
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

function issueLabel(issue: string): string {
  switch (issue) {
    case "UNRELEASED":
      return "Unreleased";
    case "EMAIL_PENDING":
      return "Email pending";
    case "EMAIL_FAILED":
      return "Email failed";
    default:
      return issue;
  }
}

export function PayslipDeliveryReportView({
  data,
}: {
  data: PayslipDeliveryReport;
}) {
  return (
    <ReportLayout
      title="Payslip delivery status"
      description={
        data.emailOn
          ? "Posted payslips not yet released to employees or with pending/failed email delivery. Retry from the pay-run payslips page — status only flips to sent after SMTP succeeds."
          : "Posted payslips not yet released to employees. Email isn't set up, so only releasing is tracked: once released, each person can open their payslip in the app."
      }
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/payroll/payslip-delivery")}
          exportHref="/reports/payroll/payslip-delivery/export"
        />
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Unreleased", value: data.summary.unreleased },
          ...(data.emailOn
            ? [
                { label: "Email pending", value: data.summary.emailPending },
                { label: "Email failed", value: data.summary.emailFailed },
              ]
            : []),
        ]}
      />

      {data.rows.length === 0 ? (
        <ReportEmptyState message={data.emailOn ? "All posted payslips are released and delivered." : "All posted payslips are released."} />
      ) : (
        <ReportTable
          headers={[
            "Employee",
            "Period",
            "Run",
            "Issue",
            "Email status",
            "Posted",
            "Ops",
          ]}
        >
          {data.rows.map((row) => (
            <ReportTableRow key={row.payslipId}>
              <ReportTableCell>
                <Link
                  href={`/payroll/employees/${row.employeeId}/payslip`}
                  className="font-medium hover:underline"
                >
                  {row.employeeName}
                </Link>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {row.employeeNumber}
                </div>
              </ReportTableCell>
              <ReportTableCell>{row.periodKey}</ReportTableCell>
              <ReportTableCell>
                <Link
                  href={row.payRunPayslipsHref}
                  className="hover:underline"
                >
                  {row.runNumber}
                </Link>
              </ReportTableCell>
              <ReportTableCell>
                <Badge
                  variant={
                    row.issue === "EMAIL_FAILED" || row.issue === "UNRELEASED"
                      ? "warning"
                      : "secondary"
                  }
                >
                  {issueLabel(row.issue)}
                </Badge>
              </ReportTableCell>
              <ReportTableCell>{row.emailDeliveryStatus ?? "—"}</ReportTableCell>
              <ReportTableCell className="text-xs text-muted-foreground">
                {formatDisplayDate(row.postedAt, { fallback: "—" })}
              </ReportTableCell>
              <ReportTableCell>
                <Link
                  href={row.payRunPayslipsHref}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  {row.issue === "UNRELEASED"
                    ? "Release"
                    : row.issue === "EMAIL_FAILED"
                      ? "Retry"
                      : "Open"}
                </Link>
              </ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
