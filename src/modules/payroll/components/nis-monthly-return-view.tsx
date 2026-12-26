import Link from "next/link";
import { AlertTriangle, Printer } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { MoneyAmount } from "@/src/components/money-amount";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate } from "@/src/lib/format";
import type { NisMonthlyReturn, NisReturnGroup } from "@/src/modules/payroll/data/get-nis-monthly-return";
import { ReportEmptyState, ReportGenerateButton, ReportLayout } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";

const FREQUENCY_LABEL: Record<string, string> = { MONTHLY: "Monthly", FORTNIGHTLY: "Fortnightly", BIWEEKLY: "Fortnightly", WEEKLY: "Weekly", SEMI_MONTHLY: "Semi-monthly" };

function date(value: string | null) {
  return value ? formatDisplayDate(new Date(`${value}T12:00:00Z`)) : "";
}

export function Ni184Table({ group }: { group: NisReturnGroup }) {
  return (
    <div className="overflow-x-auto">
      <table className="phone-cards w-full min-w-[62rem] text-sm" data-testid="ni184-table">
        <thead>
          <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">1. NI number</th>
            <th className="py-2 pr-3 font-medium">2. Name (surname, first name)</th>
            <th className="py-2 pr-3 font-medium">3. Date of birth</th>
            <th className="py-2 pr-3 font-medium">4. Date employed / last date worked</th>
            <th className="py-2 pr-3 text-right font-medium">5. Salary for period</th>
            <th className="py-2 pr-3 text-right font-medium">6. Contribution due weekly</th>
            <th className="py-2 text-right font-medium">7. Total value of contributions</th>
          </tr>
        </thead>
        <tbody>
          {group.lines.map((line) => (
            <tr key={line.employeeId} className="border-b border-border/50">
              <td className={`py-2 pr-3 tabular-nums ${line.nisNumberValid ? "" : "text-destructive"}`}>{line.nisNumber || "missing"}</td>
              <td data-label="2. Name (surname, first name)" className="py-2 pr-3">
                <span className="font-medium">{line.surname.toUpperCase()}</span>, {line.firstName}
              </td>
              <td data-label="3. Date of birth" className="py-2 pr-3">{date(line.dateOfBirth)}</td>
              <td data-label="4. Date employed / last date worked" className="py-2 pr-3">
                {line.dateEmployed ? `Employed ${date(line.dateEmployed)}` : ""}
                {line.lastDateWorked ? `Last worked ${date(line.lastDateWorked)}` : ""}
              </td>
              <td data-label="5. Salary for period" className="py-2 pr-3 text-right"><MoneyAmount value={line.salaryForPeriod} currency="TTD" size="sm" align="end" /></td>
              <td data-label="6. Contribution due weekly" className="py-2 pr-3 text-right"><MoneyAmount value={line.weeklyContribution} currency="TTD" size="sm" align="end" /></td>
              <td data-label="7. Total value of contributions" className="py-2 text-right"><MoneyAmount value={line.totalContribution} currency="TTD" size="sm" align="end" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Ni187Summary({ group }: { group: NisReturnGroup }) {
  const s = group.summary;
  const rows: Array<[string, React.ReactNode]> = [
    ["1. Employees at end of previous period", s.employeesAtEndOfPreviousPeriod],
    ["2. Employees who left this period", s.employeesWhoLeft],
    ["3. Employees who started this period", s.employeesWhoStarted],
    ["4. Employees at end of this period", s.employeesAtEndOfThisPeriod],
    ["Number of employees being paid for", s.employeesBeingPaidFor],
    ["Number of weeks in period", s.weeksInPeriod],
    ["Total no. of contributions paid this period", s.totalContributionsPaid],
    ["(a) Balance b/f", "____________"],
    ["(b) Contributions due this period", <MoneyAmount key="b" value={s.contributionsDue} currency="TTD" size="sm" align="end" />],
    ["(f) Amount paid", "____________"],
    ["(g) Balance c/f", "____________"],
  ];
  return (
    <table className="w-full max-w-xl text-sm" data-testid="ni187-summary">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-b border-border/50">
            <td className="py-1.5 pr-4 text-muted-foreground">{label}</td>
            <td className="py-1.5 text-right tabular-nums">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function NisMonthlyReturnView({ data }: { data: NisMonthlyReturn }) {
  const { employer } = data;
  const employerMissing = !employer.nisRegistrationNumber || !employer.address;
  return (
    <ReportLayout
      title="NIS monthly return (NI 184 / NI 187)"
      description={
        <>
          Contribution schedule and summary for {data.monthLabel}, from posted payslips. Submit and pay{" "}
          <Term code="NIB">NIBTT</Term> by the last day of the month, at the latest{" "}
          {data.dueDate ? date(data.dueDate) : "the 15th of the next month"} (25% penalty after that).
        </>
      }
      actions={<ReportOverflowActions printHref={`/reports/payroll/nis-return/print?period=${data.periodKey}`} exportHref={`/reports/payroll/nis-return/export?period=${data.periodKey}`} />}
      filters={
        <form method="get" action="/reports/payroll/nis-return" className="flex flex-wrap items-end gap-3 print:hidden">
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Month</span>
            <select name="period" defaultValue={data.periodKey} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
              {(data.availablePeriodKeys.includes(data.periodKey) ? data.availablePeriodKeys : [data.periodKey, ...data.availablePeriodKeys]).map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </label>
          <ReportGenerateButton />
        </form>
      }
    >
      <div className="space-y-6" data-testid="nis-return">
        {employerMissing || data.invalidNisNumbers.length > 0 ? (
          <section className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="nis-return-issues">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="size-4 text-warning-ink" aria-hidden /> Check before submitting
            </p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {employerMissing ? (
                <li>
                  Your NIS employer registration number or address is not set.{" "}
                  <Link href="/payroll/settings/filing" className="text-primary underline-offset-4 hover:underline">
                    Open employer filing details
                  </Link>
                </li>
              ) : null}
              {data.invalidNisNumbers.map((person) => (
                <li key={person.employeeId}>
                  <Link href={`/payroll/employees/${person.employeeId}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                    {person.name}
                  </Link>
                  : NIS number missing or not nine digits (first and third digit 0 or 1).
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {data.groups.length === 0 ? (
          <ReportEmptyState message={`No posted payslips with NIS for ${data.monthLabel}.`} hint="Choose another month above." />
        ) : null}

        {data.groups.map((group) => (
          <section key={group.frequency} className="space-y-4 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-heading">
                {FREQUENCY_LABEL[group.frequency] ?? group.frequency} pay · contribution period {date(group.periodStart)} to {date(group.periodEnd)}
              </h2>
              <p className="text-xs text-muted-foreground">
                Employer {employer.tradeName || "—"} · Reg. no. {employer.nisRegistrationNumber || "not set"} · {group.summary.weeksInPeriod} weeks in period
              </p>
            </div>
            <Ni184Table group={group} />
            <div className="grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-heading">NI 187 summary</h3>
                <Ni187Summary group={group} />
              </div>
              <div className="space-y-2 text-xs text-muted-foreground">
                <p>
                  Employee share <MoneyAmount value={group.summary.employeeShare} currency="TTD" size="sm" /> · Employer share{" "}
                  <MoneyAmount value={group.summary.employerShare} currency="TTD" size="sm" />
                </p>
                {group.summary.headCountMismatch ? (
                  <p className="text-warning-ink">
                    The head count the NI 187 arrives at ({group.summary.employeesAtEndOfThisPeriod}) differs from the number being paid for ({group.summary.employeesBeingPaidFor}). Check for people paid last month who were not paid this month, or new starters without a start date.
                  </p>
                ) : null}
                <p>Fill in the balance brought forward and the amount paid by hand, sign and stamp both forms.</p>
              </div>
            </div>
          </section>
        ))}

        <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={`/reports/payroll/nis-return/print?period=${data.periodKey}`} target="_blank" data-testid="nis-return-print">
          <Printer className="size-4" aria-hidden /> Print NI 184 and NI 187
        </Link>
      </div>
    </ReportLayout>
  );
}
