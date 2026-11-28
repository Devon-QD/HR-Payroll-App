import Link from "next/link";
import { Landmark } from "lucide-react";

import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { StatutoryRemittanceReport } from "@/src/modules/payroll/data/get-statutory-remittance";
import { remittanceKitHref } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";
import {
  ReportEmptyState,
  ReportGenerateButton,
  ReportLayout,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";

export function StatutoryRemittanceReport({
  data,
}: {
  data: StatutoryRemittanceReport;
}) {
  const { selectedPeriodKey, availablePeriodKeys, totalsByCurrency, payslipCount } =
    data;
  const periodLabel =
    data.periodName ??
    formatPayslipPeriodLabel(selectedPeriodKey) ??
    selectedPeriodKey;
  const mixed = totalsByCurrency.length > 1;
  const optionKeys = [
    ...new Set([selectedPeriodKey, ...availablePeriodKeys]),
  ].sort((a, b) => b.localeCompare(a));

  return (
    <ReportLayout
      title="Statutory remittance"
      description="PAYE, NIS (employee + employer), and Health Surcharge due for the selected month — summed from posted payslips only. Verify against BIR/NIB filing before payment."
      actions={
        <ReportOverflowActions
          printHref={reportPrintHref("/reports/payroll/remittance", {
            month: selectedPeriodKey,
            })}
          exportHref={`/reports/payroll/remittance/export?month=${selectedPeriodKey}`}
        />
      }
      filters={
        <form
          method="get"
          action="/reports/payroll/remittance"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Month</span>
            <Input
              type="month"
              name="month"
              defaultValue={selectedPeriodKey}
              className="w-[11rem]"
              required
            />
          </label>
          <ReportGenerateButton />
          {optionKeys.length > 0 ? (
            <p className="pb-2 text-xs text-muted-foreground">
              Posted months available:{" "}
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
        For month-end filing (totals + NIS detail print/export), use the{" "}
        <Link
          href={remittanceKitHref(selectedPeriodKey)}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          month-end remittance kit
        </Link>
        .
      </p>
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="size-4 text-muted-foreground" />
            <SectionHeading>{periodLabel}</SectionHeading>
          </div>
          <span className="text-xs text-muted-foreground">
            {payslipCount} posted payslip{payslipCount === 1 ? "" : "s"}
          </span>
        </div>

        {payslipCount === 0 ? (
          <ReportEmptyState
            message={`No posted payslips for ${periodLabel}. Draft runs are not counted.`}
            hint="Choose another month above and click Generate report to refresh."
          />
        ) : (
          <div className="space-y-5">
            {mixed ? (
              <p className="text-xs text-muted-foreground">
                Mixed currencies — totals shown per currency. Unlike
                currencies are not summed together.
              </p>
            ) : null}

            {totalsByCurrency.map((total) => (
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
    </ReportLayout>
  );
}
