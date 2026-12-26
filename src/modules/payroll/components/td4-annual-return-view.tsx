import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, FileText, Printer } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate } from "@/src/lib/format";
import type { Td4AnnualReturn } from "@/src/modules/payroll/data/get-td4-annual-return";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { ReportEmptyState, ReportGenerateButton, ReportLayout } from "@/src/modules/reports/components/report-layout";
import { Td4StartQuestions } from "@/src/modules/payroll/components/td4-start-questions";
import { Td4CertificatesPanel } from "@/src/modules/payroll/components/td4-certificates-panel";
import type { Td4CertificateOverview } from "@/src/modules/payroll/data/get-td4-certificates";
import { TD4_CERTIFICATE_STATUS_LABEL } from "@/src/modules/payroll/lib/td4-certificates";
import { Badge } from "@/components/ui/badge";
import { blocksTd4, type Td4Issue } from "@/src/modules/payroll/lib/td4";
import { CalmCard } from "@/src/components/record/detail";

function IssueLink({ issue }: { issue: Td4Issue }) {
  if (!issue.href) return null;
  return (
    <>
      {" "}
      <Link href={issue.href} className="text-primary underline-offset-4 hover:underline">
        Open
      </Link>
    </>
  );
}

function Money({ value }: { value: number }) {
  return <MoneyAmount value={value} currency="TTD" size="sm" align="end" />;
}

export function Td4AnnualReturnView({
  data,
  certificates,
  canChange = false,
  canApprove = false,
}: {
  data: Td4AnnualReturn;
  certificates?: Td4CertificateOverview;
  canChange?: boolean;
  canApprove?: boolean;
}) {
  const { year, records, issues, totals, employer, ready } = data;
  const blocking = issues.filter(blocksTd4);
  const warnings = issues.filter((issue) => !blocksTd4(issue));
  const employerIssues = blocking.filter((issue) => issue.employeeId == null);
  const employeeIssues = blocking.filter((issue) => issue.employeeId != null);
  return (
    <ReportLayout
      title="TD4 and annual return"
      description={
        <>
          Year-end <Term code="PAYE">PAYE</Term> filing for {year}, from posted payslips. Give each employee their{" "}
          <Term code="TD4">TD4</Term> and file the TD4 Summary with the <Term code="BIR">Board of Inland Revenue</Term> by{" "}
          {formatDisplayDate(new Date(`${data.dueDate}T12:00:00Z`))}.
        </>
      }
      actions={
        records.length > 0 ? (
          <ReportDownloadButton href={`/reports/payroll/td4/export?year=${year}`} />
        ) : undefined
      }
      filters={
        <form method="get" action="/reports/payroll/td4" className="flex flex-wrap items-end gap-3 print:hidden">
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Income year</span>
            <Input type="number" name="year" min="2000" max="2100" defaultValue={year} className="w-[8rem]" required />
          </label>
          <ReportGenerateButton />
        </form>
      }
    >
      <div className="space-y-6" data-testid="td4-return">
        <section className="rounded-xl border border-border bg-card p-5" data-testid="td4-readiness">
          {ready || records.length === 0 ? (
            ready ? (
              <p className="flex items-center gap-2 text-sm font-medium text-success">
                <CheckCircle2 className="size-4" aria-hidden /> Ready: {records.length} TD4 records pass the e-Tax checks.
              </p>
            ) : null
          ) : (
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2 font-medium text-warning-ink">
                <AlertTriangle className="size-4 text-warning-ink" aria-hidden />
                {blocking.length} {blocking.length === 1 ? "thing" : "things"} to fix before filing
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground" data-testid="td4-issues">
                {employerIssues.map((issue) => (
                  <li key={issue.message}>
                    {issue.message}{" "}
                    {issue.href?.startsWith("#") ? (
                      <a href={issue.href} className="text-primary underline-offset-4 hover:underline">
                        Answer now
                      </a>
                    ) : (
                      <Link href={issue.href ?? "/payroll/settings/filing"} className="text-primary underline-offset-4 hover:underline">
                        {issue.href ? "Open" : "Open employer filing details"}
                      </Link>
                    )}
                  </li>
                ))}
                {employeeIssues.map((issue) => (
                  <li key={`${issue.employeeId}-${issue.message}`}>
                    <Link href={`/payroll/employees/${issue.employeeId}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                      {issue.employeeName}
                    </Link>
                    : {issue.message}
                    <IssueLink issue={issue} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {warnings.length > 0 ? (
            <div className="mt-4 space-y-2 border-t border-border/60 pt-4 text-sm" data-testid="td4-warnings">
              <p className="font-medium text-heading">Worth checking ({warnings.length})</p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {warnings.map((issue) => (
                  <li key={`${issue.employeeId ?? issue.employeeName}-${issue.message}`}>
                    <span className="font-medium text-foreground">{issue.employeeName}</span>: {issue.message}
                    <IssueLink issue={issue} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <Td4StartQuestions questions={data.startQuestions} year={year} canChange={canChange} />

        {certificates ? (
          <Td4CertificatesPanel year={year} overview={certificates} ready={ready} employees={records.length} canPrepare={canChange} canApprove={canApprove} />
        ) : null}

        <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5" data-testid="td4-summary">
          <div>
            <p className="text-xs text-muted-foreground">Employees</p>
            <p className="text-lg font-semibold tabular-nums">{totals.employees}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Gross earnings</p>
            <MoneyAmount value={totals.grossEarnings} currency="TTD" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Income tax (PAYE)</p>
            <MoneyAmount value={totals.incomeTax} currency="TTD" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">NIS deducted</p>
            <MoneyAmount value={totals.nisDeducted} currency="TTD" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Health surcharge</p>
            <MoneyAmount value={totals.healthSurcharge} currency="TTD" />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-5">
            These are the TD4 Summary totals. Employer: {employer.tradeName || "—"} · BIR {employer.birNumber || "not set"} · {employer.payeNumber || "PAYE account not set"}
          </p>
        </section>

        <CalmCard title="Files and certificates" className="space-y-3">
          <div className="flex flex-wrap gap-2">
              <a className={buttonVariants({ size: "sm" })} href={`/reports/payroll/td4/etax?year=${year}`} data-testid="td4-etax-download">
                <Download className="size-4" aria-hidden /> e-Tax upload file (CSV)
              </a>
              <a className={buttonVariants({ size: "sm", variant: "outline" })} href={`/reports/payroll/td4/merge?year=${year}`} data-testid="td4-merge-download">
                <FileText className="size-4" aria-hidden /> Mail-merge file for IRD&apos;s TD4 template
              </a>
              <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={`/reports/payroll/td4/print?year=${year}`} target="_blank" data-testid="td4-print">
                <Printer className="size-4" aria-hidden /> Print employee TD4 statements
              </Link>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>
              <strong>e-Tax:</strong> in the PAYE Annual Return, attach this file as the TD-4 Supplementary Record (27 fields, no header row, amounts to the cent). If e-Tax asks for whole dollars, use{" "}
              <a className="underline" href={`/reports/payroll/td4/etax?year=${year}&rounding=dollars`}>
                the whole-dollar version
              </a>
              .
            </li>
            <li>
              <strong>Certificates:</strong> IRD requires its own TD4 template. Open IRD&apos;s Word template and use the mail-merge file to fill it, then print the original and a copy for each employee, stamp and initial.
            </li>
            <li>The statements printed here show the same figures for checking with each employee; they are not the IRD form.</li>
          </ul>
        </CalmCard>

        <section>
          <div className="overflow-x-auto">
            <table className="phone-cards w-full min-w-[66rem] text-sm" data-testid="td4-table">
              <thead>
                <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Employee</th>
                  <th className="py-2 pr-3 font-medium">BIR / NIS</th>
                  <th className="py-2 pr-3 text-right font-medium">Weeks</th>
                  <th className="py-2 pr-3 text-right font-medium">Remuneration</th>
                  <th className="py-2 pr-3 text-right font-medium">Allowances</th>
                  <th className="py-2 pr-3 text-right font-medium">Gross</th>
                  <th className="py-2 pr-3 text-right font-medium">NIS</th>
                  <th className="py-2 pr-3 text-right font-medium">Income tax</th>
                  <th className="py-2 pr-3 text-right font-medium">Health</th>
                  <th className="py-2 font-medium">Certificate</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.employeeId} className="border-b border-border/50">
                    <td className="py-2 pr-3">
                      <Link href={`/reports/payroll/td4/${record.employeeId}?year=${year}`} className="font-medium text-primary underline-offset-4 hover:underline" data-testid="td4-employee-link">
                        {record.employeeName}
                      </Link>
                      <p className="text-xs text-muted-foreground">{record.employeeNumber}</p>
                    </td>
                    <td data-label="BIR / NIS" className="py-2 pr-3 text-xs tabular-nums text-muted-foreground">
                      {record.employeeBirNumber || "—"}
                      <br />
                      {record.employeeNisNumber || "—"}
                    </td>
                    <td data-label="Weeks" className="py-2 pr-3 text-right tabular-nums">{record.weeksEmployed}</td>
                    <td data-label="Remuneration" className="py-2 pr-3 text-right"><Money value={record.remuneration} /></td>
                    <td data-label="Allowances" className="py-2 pr-3 text-right"><Money value={record.travelAllowance + record.otherAllowance} /></td>
                    <td data-label="Gross" className="py-2 pr-3 text-right"><Money value={record.grossEarnings} /></td>
                    <td data-label="NIS" className="py-2 pr-3 text-right"><Money value={record.nisDeducted} /></td>
                    <td data-label="Income tax" className="py-2 pr-3 text-right"><Money value={record.incomeTax} /></td>
                    <td data-label="Health" className="py-2 pr-3 text-right"><Money value={record.healthSurchargeAmount} /></td>
                    <td data-label="Certificate" className="py-2" data-testid="td4-cert-status">
                      {(() => {
                        const cert = certificates?.byEmployee[record.employeeId];
                        if (!cert) return <span className="text-xs text-muted-foreground">{TD4_CERTIFICATE_STATUS_LABEL.NONE}</span>;
                        return (
                          <Badge variant={cert.status === "ISSUED" || cert.status === "APPROVED" ? "success" : "secondary"}>
                            {TD4_CERTIFICATE_STATUS_LABEL[cert.status]}
                            {cert.version > 1 ? ` v${cert.version}` : ""}
                            {cert.matchesLive ? "" : " · changed"}
                          </Badge>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {records.length === 0 ? (
            <ReportEmptyState message={`No posted payslips for ${year}.`} hint="Choose another income year above." />
          ) : null}
        </section>
      </div>
    </ReportLayout>
  );
}
