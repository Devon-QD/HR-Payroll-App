import Link from "next/link";
import { Landmark, Receipt } from "lucide-react";

import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { StatutoryRemittanceKit } from "@/src/modules/payroll/data/get-statutory-remittance-kit";
import { StatutoryRemittanceLedgerPanel } from "@/src/modules/payroll/components/statutory-remittance-ledger-panel";
import { REMITTANCE_KIT_AGENCIES } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";
import {
  ReportEmptyState,
  ReportGenerateButton,
  ReportLayout,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import {
  ReportTable,
  ReportTableCell,
  ReportTableRow,
} from "@/src/modules/reports/components/report-table";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";

export function StatutoryRemittanceKitView({
  data,
  canManage = false,
}: {
  data: StatutoryRemittanceKit;
  canManage?: boolean;
}) {
  const {
    selectedPeriodKey,
    availablePeriodKeys,
    frame,
    remittance,
    nisDetail,
    ledger,
  } = data;
  const periodLabel = frame.payrollMonthLabel;
  const mixed = remittance.totalsByCurrency.length > 1;
  const optionKeys = [
    ...new Set([selectedPeriodKey, ...availablePeriodKeys]),
  ].sort((a, b) => b.localeCompare(a));
  const kitBase = "/reports/payroll/remittance-kit";

  return (
    <ReportLayout
      title="Month-end remittance kit"
      description="Trinidad & Tobago statutory remittance pack for the selected payroll month — PAYE, NIS (employee + employer), Health Surcharge, and employee NIS detail from posted payslips."
      size="xl"
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref(kitBase, { month: selectedPeriodKey })}
          exportHref={`${kitBase}/export?month=${selectedPeriodKey}`}
          printLabel="Print pack"
        />
      }
      filters={
        <form
          method="get"
          action={kitBase}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Payroll month</span>
            <Input
              type="month"
              name="month"
              defaultValue={selectedPeriodKey}
              className="w-[11rem]"
              required
            />
          </label>
          <ReportGenerateButton label="Open kit" />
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
      <section className="mb-8 rounded-lg border border-border/70 bg-muted/15 px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Remittance cycle
            </p>
            <p className="mt-1 text-sm text-foreground">
              Payroll month <span className="font-medium">{periodLabel}</span>
              {" → "}
              prepare remittance in{" "}
              <span className="font-medium">{frame.remittanceCycleLabel}</span>
            </p>
            <p className="mt-2 max-w-2xl text-xs text-muted-foreground">
              {frame.guidance}
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {remittance.payslipCount} posted payslip
            {remittance.payslipCount === 1 ? "" : "s"}
          </span>
        </div>
        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          {REMITTANCE_KIT_AGENCIES.map((line) => {
            const ledgerEntry = ledger?.entries.find(
              (entry) => entry.agency.toLowerCase() === line.id,
            );
            return (
              <li
                key={line.id}
                className="rounded-md border border-border/60 bg-background/60 px-3 py-2"
              >
                <p className="text-xs font-medium text-foreground">
                  {line.agency}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {line.purpose}
                </p>
                {ledgerEntry ? (
                  <p className="mt-1.5 text-[0.6875rem] font-medium text-foreground/80">
                    Ledger:{" "}
                    {ledgerEntry.amountDue <= 0 &&
                    ledgerEntry.status !== "PAID_FILED"
                      ? "Nothing due"
                      : ledgerEntry.status === "PAID_FILED"
                        ? "Paid / filed"
                        : ledgerEntry.status === "PREPARED"
                          ? "Prepared"
                          : "Due"}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {ledger ? (
        <StatutoryRemittanceLedgerPanel
          ledger={ledger}
          canManage={canManage}
        />
      ) : null}

      <section className="mb-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="size-4 text-muted-foreground" />
            <SectionHeading>Statutory totals</SectionHeading>
          </div>
          <Link
            href={`/reports/payroll/remittance?month=${selectedPeriodKey}`}
            className="text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Totals-only report
          </Link>
        </div>

        {remittance.payslipCount === 0 ? (
          <ReportEmptyState
            message={`No posted payslips for ${periodLabel}.`}
            hint="Choose another month above. Draft runs are not counted."
          />
        ) : (
          <div className="space-y-5">
            {mixed ? (
              <p className="text-xs text-muted-foreground">
                Mixed currencies — totals shown per currency. Unlike currencies
                are not summed together.
              </p>
            ) : null}

            {remittance.totalsByCurrency.map((total) => (
              <div
                key={total.currency}
                className="rounded-lg border border-border/70 bg-muted/20 px-4 py-4"
              >
                {mixed ? (
                  <p className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {total.currency}
                  </p>
                ) : null}
                <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      PAYE (income tax)
                    </p>
                    <div className="mt-1.5">
                      <MoneyAmount
                        value={total.paye}
                        currency={total.currency}
                        size="card"
                      />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      NIS — employee
                    </p>
                    <div className="mt-1.5">
                      <MoneyAmount
                        value={total.nisEmployee}
                        currency={total.currency}
                        size="card"
                      />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      NIS — employer
                    </p>
                    <div className="mt-1.5">
                      <MoneyAmount
                        value={total.nisEmployer}
                        currency={total.currency}
                        size="card"
                      />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Health Surcharge
                    </p>
                    <div className="mt-1.5">
                      <MoneyAmount
                        value={total.health}
                        currency={total.currency}
                        size="card"
                      />
                    </div>
                  </div>
                </div>
                <div className="mt-4 border-t border-border/60 pt-4">
                  <p className="text-xs text-muted-foreground">
                    Total statutory remittance
                  </p>
                  <div className="mt-1.5">
                    <MoneyAmount
                      value={total.totalRemittance}
                      currency={total.currency}
                      size="card"
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    PAYE + NIS (employee) + NIS (employer) + Health Surcharge.
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="size-4 text-muted-foreground" />
            <SectionHeading>Employee NIS detail</SectionHeading>
          </div>
          <Link
            href={`/reports/payroll/nis-detail?month=${selectedPeriodKey}`}
            className="text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            NIS detail report
          </Link>
        </div>

        {nisDetail.rows.length === 0 ? (
          <ReportEmptyState
            message={`No NIS detail rows for ${periodLabel}.`}
            hint="Posted payslips for this month will appear here with class, weeks, and EE/ER amounts."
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
            {nisDetail.rows.map((row) => (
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
                <ReportTableCell className="text-xs">
                  {row.runNumber}
                </ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
        )}
      </section>
    </ReportLayout>
  );
}
