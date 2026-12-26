import Link from "next/link";
import { AlertTriangle, Download, Settings2 } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import type { PayrollJournalReport } from "@/src/modules/payroll/data/get-payroll-journal";
import { JOURNAL_FILE_FORMAT_LABEL, JOURNAL_FILE_FORMATS } from "@/src/modules/payroll/lib/accounting-export";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { ReportEmptyState, ReportGenerateButton, ReportLayout } from "@/src/modules/reports/components/report-layout";

export function PayrollJournalView({ data }: { data: PayrollJournalReport }) {
  const query = data.scope.kind === "run" ? `run=${data.scope.runId}` : `period=${data.scope.periodKey}`;
  const balanced = data.journals.every((journal) => journal.balanced);
  const months = data.scope.kind === "month" && !data.availablePeriodKeys.includes(data.scope.periodKey) ? [data.scope.periodKey, ...data.availablePeriodKeys] : data.availablePeriodKeys;
  return (
    <ReportLayout
      title="Payroll journal"
      description={`Double-entry journal for ${data.title}, from posted payslips, using your account mapping. Import it into your accounting system instead of keying payroll in by hand.`}
      actions={
        data.journals.length > 0 && balanced ? (
          <ReportDownloadButton href={`/reports/payroll/journal/export?${query}&format=xlsx`} />
        ) : undefined
      }
      filters={
        <form method="get" action="/reports/payroll/journal" className="flex flex-wrap items-end gap-3 print:hidden">
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Month</span>
            <select name="period" defaultValue={data.scope.kind === "month" ? data.scope.periodKey : ""} className="h-9 rounded-lg border border-border bg-card px-2 text-sm" data-testid="journal-month">
              {data.scope.kind === "run" ? <option value="">—</option> : null}
              {months.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">or one pay run</span>
            <select name="run" defaultValue={data.scope.kind === "run" ? data.scope.runId : ""} className="h-9 max-w-72 rounded-lg border border-border bg-card px-2 text-sm" data-testid="journal-run">
              <option value="">All runs in the month</option>
              {data.availableRuns.map((run) => (
                <option key={run.id} value={run.id}>
                  {run.runNumber} · {run.periodName}
                </option>
              ))}
            </select>
          </label>
          <ReportGenerateButton />
        </form>
      }
    >
      <div className="space-y-6" data-testid="payroll-journal">
        {data.journals.length === 0 ? (
          <ReportEmptyState message={`No posted payslips for ${data.title}.`} hint="Choose another month or pay run above." />
        ) : null}

        {!balanced ? (
          <section className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm" data-testid="journal-unbalanced">
            <AlertTriangle className="mt-0.5 size-4 text-destructive" aria-hidden />
            <p>
              This journal does not balance, so it can&apos;t be downloaded.{" "}
              {data.journals.reduce((sum, journal) => sum + journal.unbalancedPayslips, 0)} payslip(s) have gross pay minus deductions different from net pay. Check the pay run before posting it to your books.
            </p>
          </section>
        ) : null}

        {data.journals.map((journal) => (
          <section key={journal.currency} className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-heading">
                Journal {data.journals.length > 1 ? `${data.journalNumber}-${journal.currency}` : data.journalNumber} · {formatDisplayDate(new Date(`${data.date}T12:00:00Z`))} · {journal.currency}
              </h2>
              <p className="text-xs text-muted-foreground" data-testid="journal-meta">
                {journal.payslipCount} payslips
                {data.runs.length > 0 ? ` · runs ${data.runs.map((run) => run.runNumber).join(", ")}` : ""}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="phone-cards w-full min-w-[44rem] text-sm" data-testid="journal-table">
                <thead>
                  <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Account</th>
                    {data.settings.splitByDepartment ? <th className="py-2 pr-3 font-medium">Cost centre</th> : null}
                    <th className="py-2 pr-3 font-medium">Memo</th>
                    <th className="py-2 pr-3 text-right font-medium">Debit</th>
                    <th className="py-2 text-right font-medium">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {journal.lines.map((line) => (
                    <tr key={`${line.accountCode}-${line.accountName}-${line.costCentre}`} className="border-b border-border/50">
                      <td className="py-2 pr-3">
                        <span className="tabular-nums text-muted-foreground">{line.accountCode}</span> {line.accountName}
                      </td>
                      {data.settings.splitByDepartment ? <td data-label="Cost centre" className="py-2 pr-3 text-muted-foreground">{line.costCentre}</td> : null}
                      <td data-label="Memo" className="py-2 pr-3 text-muted-foreground">{line.memo}</td>
                      <td data-label="Debit" className="py-2 pr-3 text-right">{line.debit > 0 ? <MoneyAmount value={line.debit} currency={journal.currency} size="sm" align="end" /> : null}</td>
                      <td data-label="Credit" className="py-2 text-right">{line.credit > 0 ? <MoneyAmount value={line.credit} currency={journal.currency} size="sm" align="end" /> : null}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="py-2 pr-3" colSpan={data.settings.splitByDepartment ? 3 : 2}>
                      Totals {journal.balanced ? <span className="ml-2 text-xs font-normal text-success" data-testid="journal-balanced">Balanced</span> : null}
                    </td>
                    <td data-label="Debit" className="py-2 pr-3 text-right" data-testid="journal-total-debit"><MoneyAmount value={journal.totalDebit} currency={journal.currency} size="sm" align="end" /></td>
                    <td data-label="Credit" className="py-2 text-right" data-testid="journal-total-credit"><MoneyAmount value={journal.totalCredit} currency={journal.currency} size="sm" align="end" /></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        ))}

        {data.journals.length > 0 && balanced ? (
          <section className="space-y-2" data-testid="journal-downloads">
            <h2 className="text-sm font-semibold text-heading">Download for import</h2>
            <div className="flex flex-wrap gap-2">
              {JOURNAL_FILE_FORMATS.map((format) => (
                <a key={format} className={buttonVariants({ size: "sm", variant: format === "generic" ? "default" : "outline" })} href={`/reports/payroll/journal/export?${query}&format=${format}`} data-testid={`journal-download-${format}`}>
                  <Download className="size-4" aria-hidden /> {JOURNAL_FILE_FORMAT_LABEL[format]}
                </a>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Dates are written as {data.settings.dateFormat}. QuickBooks Online: Settings → Import data → Journal entries. Xero: Accounting → Manual journals → Import.
            </p>
          </section>
        ) : null}

        <Link className={buttonVariants({ size: "sm", variant: "ghost" })} href="/payroll/settings/accounting" data-testid="journal-settings-link">
          <Settings2 className="size-4" aria-hidden /> Account mapping
        </Link>
      </div>
    </ReportLayout>
  );
}
