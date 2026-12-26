import Link from "@/src/components/app/link";

import { PayRunWorkspaceHeaderActions } from "@/src/modules/payroll/components/pay-run-workspace-shell";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MoneyAmount } from "@/src/components/money-amount";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { OverflowMenu } from "@/src/components/overflow-menu";
import type { PayRunPaysheetData } from "@/src/modules/payroll/data/get-pay-run-paysheet";

const employerKpiClass =
  "rounded-xl border border-info/25 bg-info-bg";
const employerKpiLabelClass =
  "text-info-foreground";
const employerThClass =
  "border-l border-info/40 bg-info/15 px-3 py-2.5 text-right font-medium text-info-foreground";
const employerTdClass =
  "border-l border-info/40 bg-info/10 px-3 py-2.5 text-right text-info-foreground";
const nisTotalThClass =
  "bg-info/15 px-3 py-2.5 text-right font-semibold text-info-foreground";
const nisTotalTdClass =
  "bg-info/10 px-3 py-2.5 text-right font-medium text-info-foreground";

function PaysheetMoney({
  amount,
  currency,
  className,
}: {
  amount: number;
  currency: string;
  className?: string;
}) {
  return (
    <MoneyAmount
      value={amount}
      currency={currency}
      size="sm"
      align="end"
      className={className}
    />
  );
}

export function PayRunPaysheetView({ data }: { data: PayRunPaysheetData }) {
  const { currency, totals } = data;
  const base = `/payroll/runs/${data.payRunId}/paysheet`;

  const summaryItems = [
    { label: "Gross", value: totals.grossPay, employer: false },
    { label: "PAYE", value: totals.paye, employer: false },
    { label: "NIS (ee)", value: totals.nisEmployee, employer: false },
    { label: "Health", value: totals.healthSurcharge, employer: false },
    {
      label: "Other deductions",
      value: totals.otherDeductions,
      employer: false,
    },
    {
      label: "Total deductions",
      value: totals.totalDeductions,
      employer: false,
    },
    { label: "Net pay", value: totals.netPay, employer: false },
    { label: "NIS (er)", value: totals.nisEmployer, employer: true },
    { label: "NIS payment", value: totals.nisPayment, employer: true },
  ] as const;

  return (
    <>
      {/* Tab actions live in the pay run header, not a row of their own. */}
      <PayRunWorkspaceHeaderActions>
        <PageActionsEnd>
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={`${base}/export?format=xlsx`} />}
          >
            Download Excel
          </Button>
          <OverflowMenu
            label="Paysheet exports"
            items={[
              {
                key: "print",
                label: "Print paysheet",
                href: `${base}/print`,
              },
              {
                key: "csv",
                label: "Download CSV",
                href: `${base}/export`,
              },
            ]}
          />
        </PageActionsEnd>
      </PayRunWorkspaceHeaderActions>

      {data.isPreview ? (
        <p className="mb-6 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-muted-foreground">
          This is a <span className="font-medium text-foreground">preview</span>{" "}
          payroll register for review before approval or posting. Amounts update
          when you calculate the paysheet.
        </p>
      ) : null}

      <div className="mb-8 grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-9">
        {summaryItems.map((item) => (
          <div
            key={item.label}
            className={cn(
              "flex h-full min-w-0 flex-col rounded-xl border border-border bg-muted/20 p-3",
              item.employer && employerKpiClass,
            )}
          >
            <p
              className={cn(
                "text-sm font-medium leading-snug text-muted-foreground",
                item.employer && employerKpiLabelClass,
              )}
            >
              {item.label}
            </p>
            <div className="mt-1.5 min-w-0">
              <MoneyAmount
                value={item.value}
                currency={currency}
                size="card"
              />
            </div>
          </div>
        ))}
      </div>

      {data.rows.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          No included employees yet. Open the pay run and calculate the
          paysheet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="phone-cards w-max min-w-full text-left text-sm whitespace-nowrap">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-medium">Emp #</th>
                <th className="px-3 py-2.5 font-medium">Employee</th>
                <th className="px-3 py-2.5 font-medium">Department</th>
                <th className="px-3 py-2.5 text-right font-medium">Basic</th>
                <th className="px-3 py-2.5 text-right font-medium">Allowances</th>
                <th className="px-3 py-2.5 text-right font-medium">Gross</th>
                <th className="px-3 py-2.5 text-right font-medium">PAYE</th>
                <th className="px-3 py-2.5 text-right font-medium">NIS (ee)</th>
                <th className="px-3 py-2.5 text-right font-medium">Health</th>
                <th className="px-3 py-2.5 text-right font-medium">Other</th>
                <th className="px-3 py-2.5 text-right font-medium">Deductions</th>
                <th className="px-3 py-2.5 text-right font-medium">Net</th>
                <th className={employerThClass}>NIS (er)</th>
                <th className={nisTotalThClass}>NIS payment</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => (
                <tr
                  key={`${row.employeeNumber}-${row.coverageNote ?? row.jobTitle ?? "row"}-${index}`}
                  className="border-b border-border/60 align-top"
                >
                  <td className="px-3 py-2.5 tabular-nums text-muted-foreground">
                    {row.employeeNumber}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{row.employeeName}</div>
                    {row.jobTitle ? (
                      <div className="text-xs text-muted-foreground">
                        {row.jobTitle}
                      </div>
                    ) : null}
                    {row.coverageNote ? (
                      <div className="mt-0.5 max-w-[16rem] text-xs whitespace-normal text-muted-foreground">
                        {row.coverageNote}
                      </div>
                    ) : null}
                  </td>
                  <td data-label="Department" className="px-3 py-2.5 text-muted-foreground">
                    {row.departmentName ?? "—"}
                  </td>
                  <td data-label="Basic" className="px-3 py-2.5 text-right">
                    <PaysheetMoney amount={row.baseSalary} currency={currency} />
                  </td>
                  <td data-label="Allowances" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.allowancesTotal}
                      currency={currency}
                    />
                  </td>
                  <td data-label="Gross" className="px-3 py-2.5 text-right">
                    <PaysheetMoney amount={row.grossPay} currency={currency} />
                  </td>
                  <td data-label="PAYE" className="px-3 py-2.5 text-right">
                    <PaysheetMoney amount={row.paye} currency={currency} />
                  </td>
                  <td data-label="NIS (ee)" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.nisEmployee}
                      currency={currency}
                    />
                  </td>
                  <td data-label="Health" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.healthSurcharge}
                      currency={currency}
                    />
                  </td>
                  <td data-label="Other" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.otherDeductions}
                      currency={currency}
                    />
                  </td>
                  <td data-label="Deductions" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.totalDeductions}
                      currency={currency}
                    />
                  </td>
                  <td data-label="Net" className="px-3 py-2.5 text-right">
                    <PaysheetMoney
                      amount={row.netPay}
                      currency={currency}
                      className="font-semibold"
                    />
                  </td>
                  <td data-label="NIS (er)" className={employerTdClass}>
                    <PaysheetMoney amount={row.nisEmployer} currency={currency} />
                  </td>
                  <td data-label="NIS payment" className={nisTotalTdClass}>
                    <PaysheetMoney
                      amount={row.nisPayment}
                      currency={currency}
                      className="font-semibold"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/30 font-semibold">
                <td className="px-3 py-2.5" colSpan={3}>
                  Total
                </td>
                <td data-label="Basic" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.baseSalary}
                    currency={currency}
                  />
                </td>
                <td data-label="Allowances" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.allowancesTotal}
                    currency={currency}
                  />
                </td>
                <td data-label="Gross" className="px-3 py-2.5 text-right">
                  <PaysheetMoney amount={totals.grossPay} currency={currency} />
                </td>
                <td data-label="PAYE" className="px-3 py-2.5 text-right">
                  <PaysheetMoney amount={totals.paye} currency={currency} />
                </td>
                <td data-label="NIS (ee)" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.nisEmployee}
                    currency={currency}
                  />
                </td>
                <td data-label="Health" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.healthSurcharge}
                    currency={currency}
                  />
                </td>
                <td data-label="Other" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.otherDeductions}
                    currency={currency}
                  />
                </td>
                <td data-label="Deductions" className="px-3 py-2.5 text-right">
                  <PaysheetMoney
                    amount={totals.totalDeductions}
                    currency={currency}
                  />
                </td>
                <td data-label="Net" className="px-3 py-2.5 text-right">
                  <PaysheetMoney amount={totals.netPay} currency={currency} />
                </td>
                <td data-label="NIS (er)" className={cn(employerTdClass, "font-semibold")}>
                  <PaysheetMoney
                    amount={totals.nisEmployer}
                    currency={currency}
                  />
                </td>
                <td data-label="NIS payment" className={cn(nisTotalTdClass, "font-semibold")}>
                  <PaysheetMoney amount={totals.nisPayment} currency={currency} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {data.excludedRows.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-semibold">Excluded employees</h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="phone-cards w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Emp #</th>
                  <th className="px-3 py-2 font-medium">Employee</th>
                  <th className="px-3 py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.excludedRows.map((row) => (
                  <tr
                    key={`ex-${row.employeeNumber}`}
                    className="border-b border-border/60"
                  >
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">
                      {row.employeeNumber}
                    </td>
                    <td className="px-3 py-2">{row.employeeName}</td>
                    <td data-label="Reason" className="px-3 py-2 text-muted-foreground">
                      {row.exclusionReason ?? "Excluded"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
