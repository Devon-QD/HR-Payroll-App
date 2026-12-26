import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2 } from "lucide-react";

import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import type { Td4EmployeeDetail, Td4MonthRow } from "@/src/modules/payroll/data/get-td4-employee-detail";
import { fromCents } from "@/src/modules/payroll/lib/money";
import { blocksTd4, type Td4LineField, type Td4Record } from "@/src/modules/payroll/lib/td4";
import { TD4_EARNING_FIELD_INFO } from "@/src/modules/payroll/lib/td4-mapping";

function Money({ cents, value }: { cents?: number; value?: number }) {
  return <MoneyAmount value={value ?? fromCents(cents ?? 0)} currency="TTD" size="sm" align="end" />;
}

const displayDate = (iso: string) => formatDisplayDate(new Date(`${iso}T12:00:00Z`));

type EarningKey = Exclude<Td4LineField, "notReported">;

/** Earning fields in TD4 order, with the record key that holds the annual figure. */
const EARNING_FIELDS: Array<{ key: EarningKey; recordKey: keyof Td4Record }> = [
  { key: "remuneration", recordKey: "remuneration" },
  { key: "commission", recordKey: "commission" },
  { key: "allowanceIt76", recordKey: "allowanceIt76" },
  { key: "travelAllowance", recordKey: "travelAllowance" },
  { key: "otherAllowance", recordKey: "otherAllowance" },
  { key: "previousIncome", recordKey: "previousIncome" },
];

function payslipHref(month: Td4MonthRow) {
  return `/payroll/runs/${month.payRunId}/payslips/${month.payslipId}`;
}

/** One TD4 figure with a plain explanation and, opened, the months and pay items behind it. */
function FieldRow({
  label,
  value,
  explanation,
  children,
  testId,
}: {
  label: string;
  value: React.ReactNode;
  explanation: string;
  children?: React.ReactNode;
  testId: string;
}) {
  return (
    <details className="group border-b border-border/50 py-2" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="font-medium text-heading">{label}</span>
          <span className="block text-xs text-muted-foreground">{explanation}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {value}
          <span className="text-xs text-primary group-open:hidden">Show</span>
          <span className="hidden text-xs text-primary group-open:inline">Hide</span>
        </span>
      </summary>
      <div className="mt-2 rounded-lg bg-muted/40 p-3 text-xs">{children ?? <p className="text-muted-foreground">Nothing in this field.</p>}</div>
    </details>
  );
}

function MonthLines({ months, pick, opening }: { months: Td4MonthRow[]; pick: (month: Td4MonthRow) => { cents: number; items?: string[] }; opening?: number | null }) {
  const rows = months.map((month) => ({ month, ...pick(month) })).filter((row) => row.cents !== 0);
  if (rows.length === 0 && !opening) return <p className="text-muted-foreground">Nothing in this field.</p>;
  return (
    <table className="w-full">
      <tbody>
        {opening ? (
          <tr>
            <td className="py-1 pr-3">Opening balance (pay from us before EdgeConnect)</td>
            <td className="py-1 text-right"><Money cents={opening} /></td>
          </tr>
        ) : null}
        {rows.map((row) => (
          <tr key={row.month.payslipId}>
            <td className="py-1 pr-3">
              <Link href={payslipHref(row.month)} className="text-primary underline-offset-4 hover:underline">
                {row.month.periodName}
              </Link>{" "}
              <span className="text-muted-foreground">{row.items && row.items.length ? `· ${row.items.join(", ")}` : ""}</span>
            </td>
            <td className="py-1 text-right"><Money cents={row.cents} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Td4EmployeeDetailView({ detail }: { detail: Td4EmployeeDetail }) {
  const { record, months, opening, year, startQuestion } = detail;
  const openingIncluded = Boolean(opening && opening.verified && startQuestion?.paidBeforeEdgeConnect !== false);
  const openingCents = (pick: (o: NonNullable<Td4EmployeeDetail["opening"]>) => number) => (opening && openingIncluded ? pick(opening) : 0);
  const itemsFor = (month: Td4MonthRow, field: Td4LineField) =>
    [...new Set(month.breakdown.lines.filter((line) => line.field === field).map((line) => line.label.replace(/^Base salary — .*/, "Base salary")))];
  const sum = (pick: (month: Td4MonthRow) => number) => months.reduce((total, month) => total + pick(month), 0);
  const blocking = detail.issues.filter(blocksTd4);
  const warnings = detail.issues.filter((issue) => !blocksTd4(issue));
  const weeksFrom = record.weeksFrom ? displayDate(record.weeksFrom) : null;

  return (
    <div className="space-y-6" data-testid="td4-employee-detail">
      <Link href={`/reports/payroll/td4?year=${year}`} className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> All TD4s for {year}
      </Link>

      <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-muted-foreground">Employee</p>
          <p className="font-semibold text-heading">{record.employeeName}</p>
          <p className="text-xs text-muted-foreground">{record.employeeNumber}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">BIR / NIS</p>
          <p className="text-sm tabular-nums">{record.employeeBirNumber || "—"}</p>
          <p className="text-sm tabular-nums">{record.employeeNisNumber || "—"}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Gross earnings</p>
          <MoneyAmount value={record.grossEarnings} currency="TTD" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Income tax (PAYE)</p>
          <MoneyAmount value={record.incomeTax} currency="TTD" />
        </div>
        <div className="text-sm sm:col-span-2 lg:col-span-4">
          {blocking.length === 0 ? (
            <p className="flex items-center gap-2 font-medium text-success">
              <CheckCircle2 className="size-4" aria-hidden /> Nothing to fix for this TD4.
            </p>
          ) : (
            <div className="space-y-1">
              <p className="flex items-center gap-2 font-medium text-warning-ink">
                <AlertTriangle className="size-4 text-warning-ink" aria-hidden /> {blocking.length} {blocking.length === 1 ? "thing" : "things"} to fix
              </p>
              <ul className="list-disc pl-5 text-muted-foreground">
                {blocking.map((issue) => (
                  <li key={issue.message}>
                    {issue.message}
                    {issue.href ? (
                      <>
                        {" "}
                        <Link href={issue.href} className="text-primary underline-offset-4 hover:underline">Open</Link>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {warnings.length > 0 ? (
            <ul className="mt-2 list-disc pl-5 text-muted-foreground">
              {warnings.map((issue) => (
                <li key={issue.message}>Worth checking: {issue.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5" data-testid="td4-fields">
        <h2 className="text-sm font-semibold text-heading">TD4 figures</h2>
        <p className="mb-2 text-xs text-muted-foreground">Open any figure to see the months and pay items behind it. Each month opens its payslip.</p>

        <FieldRow
          testId="td4-field-weeks"
          label="Weeks employed"
          value={<span className="font-semibold tabular-nums">{record.weeksEmployed}</span>}
          explanation="Mondays from when we started paying them in the year to their leaving date or 31 December (at most 52)."
        >
          <p>
            Counted from <strong>{weeksFrom ?? "1 January"}</strong>
            {record.weeksFrom && startQuestion
              ? startQuestion.paidBeforeEdgeConnect === true || startQuestion.hasOpeningBalance
                ? " (their hire date or 1 January: we paid them before EdgeConnect)."
                : startQuestion.paidBeforeEdgeConnect === false
                  ? ` (their first EdgeConnect payslip, ${startQuestion.firstPaidMonth}: they were new to us).`
                  : ` (their first EdgeConnect payslip, ${startQuestion.firstPaidMonth}, until someone answers whether we paid them before).`
              : "."}
          </p>
        </FieldRow>

        {EARNING_FIELDS.map(({ key, recordKey }) => {
          const value = (record[recordKey] as number | null) ?? 0;
          const opening = key === "remuneration" ? openingCents((o) => o.grossCents) : 0;
          return (
            <FieldRow
              key={key}
              testId={`td4-field-${key}`}
              label={TD4_EARNING_FIELD_INFO[key].label}
              value={<Money value={value} />}
              explanation={TD4_EARNING_FIELD_INFO[key].hint}
            >
              <MonthLines months={months} opening={opening} pick={(month) => ({ cents: month.breakdown.fieldCents[key], items: itemsFor(month, key) })} />
            </FieldRow>
          );
        })}

        <FieldRow
          testId="td4-field-gross"
          label="Gross earnings"
          value={<Money value={record.grossEarnings} />}
          explanation="The total of the fields above: everything reported as income on the TD4."
        >
          <MonthLines months={months} opening={openingCents((o) => o.grossCents)} pick={(month) => ({ cents: month.breakdown.grossCents })} />
          {detail.leftOut.length > 0 ? (
            <p className="mt-2 text-muted-foreground">
              Left out (not income):{" "}
              {detail.leftOut.map((item, index) => (
                <span key={item.label}>
                  {index > 0 ? ", " : ""}
                  {item.label} {new Intl.NumberFormat("en-TT", { style: "currency", currency: "TTD" }).format(fromCents(item.cents))}
                </span>
              ))}
              .
            </p>
          ) : null}
        </FieldRow>

        <FieldRow
          testId="td4-field-nis"
          label="NIS deducted"
          value={<Money value={record.nisDeducted} />}
          explanation="Employee NIS taken from their pay (not the employer's share)."
        >
          <MonthLines months={months} opening={openingCents((o) => o.nisCents)} pick={(month) => ({ cents: month.breakdown.nisCents })} />
        </FieldRow>

        <FieldRow
          testId="td4-field-paye"
          label="Income tax (PAYE)"
          value={<Money value={record.incomeTax} />}
          explanation="PAYE actually deducted from their pay."
        >
          <MonthLines months={months} opening={openingCents((o) => o.payeCents)} pick={(month) => ({ cents: month.breakdown.payeCents })} />
        </FieldRow>

        <FieldRow
          testId="td4-field-health"
          label="Health Surcharge"
          value={
            <span className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {record.healthSurchargeWeeksHigher} wk @ $8.25 · {record.healthSurchargeWeeksLower} wk @ $4.80
              </span>
              <Money value={record.healthSurchargeAmount} />
            </span>
          }
          explanation="Health Surcharge deducted, and the weeks at the higher and lower weekly rate."
        >
          <MonthLines months={months} opening={openingCents((o) => o.healthCents)} pick={(month) => ({ cents: month.breakdown.healthCents, items: month.breakdown.healthWeeksHigher || month.breakdown.healthWeeksLower ? [`${month.breakdown.healthWeeksHigher + month.breakdown.healthWeeksLower} weeks`] : [] })} />
        </FieldRow>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="td4-months">
        <div>
          <h2 className="text-sm font-semibold text-heading">Month by month</h2>
          <p className="text-xs text-muted-foreground">Every posted payslip in {year}. The totals are this person&apos;s TD4.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[56rem] text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Month</th>
                <th className="py-2 pr-3 text-right font-medium">Remuneration</th>
                <th className="py-2 pr-3 text-right font-medium">Allowances</th>
                <th className="py-2 pr-3 text-right font-medium">Other income</th>
                <th className="py-2 pr-3 text-right font-medium">Gross</th>
                <th className="py-2 pr-3 text-right font-medium">NIS</th>
                <th className="py-2 pr-3 text-right font-medium">PAYE</th>
                <th className="py-2 pr-3 text-right font-medium">Health</th>
                <th className="py-2 text-right font-medium">Left out</th>
              </tr>
            </thead>
            <tbody>
              {opening ? (
                <tr className="border-b border-border/50 text-muted-foreground" data-testid="td4-opening-row">
                  <td className="py-2 pr-3">
                    Opening balance to {displayDate(opening.asOfDate)}
                    <br />
                    <span className="text-xs">{openingIncluded ? "Pay from us before EdgeConnect" : opening.verified ? "Not included (answer says we didn't pay them before)" : "Not included until verified"}</span>
                  </td>
                  <td data-label="Remuneration" className="py-2 pr-3 text-right"><Money cents={opening.grossCents} /></td>
                  <td data-label="Allowances" className="py-2 pr-3 text-right">—</td>
                  <td data-label="Other income" className="py-2 pr-3 text-right">—</td>
                  <td data-label="Gross" className="py-2 pr-3 text-right"><Money cents={opening.grossCents} /></td>
                  <td data-label="NIS" className="py-2 pr-3 text-right"><Money cents={opening.nisCents} /></td>
                  <td data-label="PAYE" className="py-2 pr-3 text-right"><Money cents={opening.payeCents} /></td>
                  <td data-label="Health" className="py-2 pr-3 text-right"><Money cents={opening.healthCents} /></td>
                  <td data-label="Left out" className="py-2 text-right">—</td>
                </tr>
              ) : null}
              {months.map((month) => {
                const b = month.breakdown;
                return (
                  <tr key={month.payslipId} className="border-b border-border/50" data-testid="td4-month-row">
                    <td className="py-2 pr-3">
                      <Link href={payslipHref(month)} className="font-medium text-primary underline-offset-4 hover:underline">
                        {month.periodName}
                      </Link>
                      <br />
                      <span className="text-xs text-muted-foreground">{month.runNumber}</span>
                    </td>
                    <td data-label="Remuneration" className="py-2 pr-3 text-right"><Money cents={b.fieldCents.remuneration} /></td>
                    <td data-label="Allowances" className="py-2 pr-3 text-right"><Money cents={b.fieldCents.travelAllowance + b.fieldCents.otherAllowance + b.fieldCents.allowanceIt76} /></td>
                    <td data-label="Other income" className="py-2 pr-3 text-right"><Money cents={b.fieldCents.commission + b.fieldCents.previousIncome} /></td>
                    <td data-label="Gross" className="py-2 pr-3 text-right"><Money cents={b.grossCents} /></td>
                    <td data-label="NIS" className="py-2 pr-3 text-right"><Money cents={b.nisCents} /></td>
                    <td data-label="PAYE" className="py-2 pr-3 text-right"><Money cents={b.payeCents} /></td>
                    <td data-label="Health" className="py-2 pr-3 text-right"><Money cents={b.healthCents} /></td>
                    <td data-label="Left out" className="py-2 text-right"><Money cents={b.notReportedCents} /></td>
                  </tr>
                );
              })}
              <tr className="font-semibold" data-testid="td4-month-totals">
                <td className="py-2 pr-3">Total (TD4)</td>
                <td data-label="Remuneration" className="py-2 pr-3 text-right"><Money value={record.remuneration} /></td>
                <td data-label="Allowances" className="py-2 pr-3 text-right"><Money value={record.travelAllowance + record.otherAllowance + (record.allowanceIt76 ?? 0)} /></td>
                <td data-label="Other income" className="py-2 pr-3 text-right"><Money value={(record.commission ?? 0) + (record.previousIncome ?? 0)} /></td>
                <td data-label="Gross" className="py-2 pr-3 text-right"><Money value={record.grossEarnings} /></td>
                <td data-label="NIS" className="py-2 pr-3 text-right"><Money value={record.nisDeducted} /></td>
                <td data-label="PAYE" className="py-2 pr-3 text-right"><Money value={record.incomeTax} /></td>
                <td data-label="Health" className="py-2 pr-3 text-right"><Money value={record.healthSurchargeAmount} /></td>
                <td data-label="Left out" className="py-2 text-right"><Money cents={sum((month) => month.breakdown.notReportedCents)} /></td>
              </tr>
            </tbody>
          </table>
        </div>
        {detail.tieOutDifferences.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-success" data-testid="td4-tie-out">
            <CheckCircle2 className="size-3.5" aria-hidden /> Matches the year-end payroll report for the same payslips.
          </p>
        ) : (
          <div className="text-xs text-warning-ink" data-testid="td4-tie-out">
            <p className="font-medium">Doesn&apos;t match the year-end payroll report:</p>
            <ul className="list-disc pl-5">
              {detail.tieOutDifferences.map((row) => (
                <li key={row.label}>
                  {row.label}: payslips {row.td4.toFixed(2)}, year-end report {row.yearEnd.toFixed(2)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
