import type { ReactNode } from "react";
import Link from "next/link";
import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { AnnualPayeProjectionResult } from "@/src/modules/payroll/lib/annual-paye-projection";

function MetaBlock({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="mt-0.5 text-sm font-medium text-foreground">{value}</div>
      {hint ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function MoneyCell({
  value,
  currency,
}: {
  value: number;
  currency: string;
}) {
  return (
    <MoneyAmount value={value} currency={currency} size="sm" align="end" />
  );
}

export function AnnualPayeProjectionWorksheet({
  projection,
  currency,
  payeConfigVersionLabel,
  isMidYearJoiner = false,
  printHref,
}: {
  projection: AnnualPayeProjectionResult;
  currency: string;
  payeConfigVersionLabel: string | null;
  /** When true, show mid-year joiner method callout. */
  isMidYearJoiner?: boolean;
  /** Opens the printable projection worksheet (uses printer paper size). */
  printHref?: string;
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <SectionHeading>Annual PAYE projection</SectionHeading>
          <p className="text-sm text-muted-foreground">
            {isMidYearJoiner ? (
              <>
                Mid-year joiner method: prior taxable YTD + this-employer YTD +
                projected remaining earnings, less personal allowance and
                qualifying deductions, then credit PAYE already paid and spread
                the balance over remaining pay periods.
              </>
            ) : (
              <>
                Calendar-year earnings and estimated PAYE position. Actual YTD is
                from posted payslips; remaining earnings are projected and are{" "}
                <span className="font-medium text-foreground">not</span> treated
                as salary already paid.
              </>
            )}
            {payeConfigVersionLabel
              ? ` Statutory schedule: ${payeConfigVersionLabel}.`
              : null}{" "}
            Org rates change via Settings → Statutory rates → PAYE (new effective-dated
            version). Employee formula overrides use approved tax-year adjustments.
          </p>
        </div>
        {printHref ? (
          <Button
            nativeButton={false}
            variant="outline"
            size="sm"
            className="shrink-0"
            render={<Link href={printHref} />}
          >
            <Printer />
            Print projection
          </Button>
        ) : null}
      </div>

      {projection.warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-ink">
          {projection.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetaBlock
          label="Remaining periods"
          value={String(projection.periods.remainingPeriods)}
          hint={`${projection.periods.payFrequency} · as of ${projection.periods.asOfDate}`}
        />
        <MetaBlock
          label="Projected annual taxable"
          value={
            <MoneyAmount
              value={projection.projectedAnnual.taxableEarnings}
              currency={currency}
              size="sm"
            />
          }
        />
        <MetaBlock
          label="Projected annual tax"
          value={
            <MoneyAmount
              value={projection.projectedAnnualTaxLiability}
              currency={currency}
              size="sm"
            />
          }
        />
        <MetaBlock
          label="Recommended PAYE / period"
          value={
            projection.recommendedPayePerPeriod != null ? (
              <MoneyAmount
                value={projection.recommendedPayePerPeriod}
                currency={currency}
                size="sm"
              />
            ) : (
              "—"
            )
          }
          hint="Preview only — does not alter payroll"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="px-3 py-2 text-right font-medium">Taxable</th>
              <th className="px-3 py-2 text-right font-medium">PAYE</th>
              <th className="px-3 py-2 text-right font-medium">Employee NIS</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <td className="px-3 py-2.5">
                Previous employer{" "}
                <span className="text-xs text-muted-foreground">(actual)</span>
              </td>
              <td data-label="Taxable" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.previousEmployer.taxableEarnings}
                  currency={currency}
                />
              </td>
              <td data-label="PAYE" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.previousEmployerPaye}
                  currency={currency}
                />
              </td>
              <td data-label="Employee NIS" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.previousEmployer.employeeNis}
                  currency={currency}
                />
              </td>
            </tr>
            <tr className="border-b">
              <td className="px-3 py-2.5">
                Current employer YTD{" "}
                <span className="text-xs text-muted-foreground">(actual)</span>
              </td>
              <td data-label="Taxable" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.currentEmployerActual.taxableEarnings}
                  currency={currency}
                />
              </td>
              <td data-label="PAYE" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.currentEmployerPaye}
                  currency={currency}
                />
              </td>
              <td data-label="Employee NIS" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.currentEmployerActual.employeeNis}
                  currency={currency}
                />
              </td>
            </tr>
            <tr className="border-b bg-muted/10">
              <td className="px-3 py-2.5">
                Projected remaining{" "}
                <span className="text-xs text-muted-foreground">(not paid)</span>
              </td>
              <td data-label="Taxable" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.projectedRemaining.taxableEarnings}
                  currency={currency}
                />
              </td>
              <td data-label="PAYE" className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                —
              </td>
              <td data-label="Employee NIS" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.projectedRemaining.employeeNis}
                  currency={currency}
                />
              </td>
            </tr>
            <tr className="border-b font-medium">
              <td className="px-3 py-2.5">Projected calendar-year total</td>
              <td data-label="Taxable" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.projectedAnnual.taxableEarnings}
                  currency={currency}
                />
              </td>
              <td data-label="PAYE" className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                —
              </td>
              <td data-label="Employee NIS" className="px-3 py-2.5 text-right">
                <MoneyCell
                  value={projection.projectedAnnual.employeeNis}
                  currency={currency}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-md border border-border/70 px-4 py-3 text-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Tax calculation
        </p>
        <dl className="mt-3 space-y-1.5">
          <div className="flex justify-between gap-4">
            <dt>Projected annual taxable earnings</dt>
            <dd>
              <MoneyAmount
                value={projection.projectedAnnual.taxableEarnings}
                currency={currency}
                size="sm"
                align="end"
              />
            </dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>Less personal allowance</dt>
            <dd className="inline-flex items-baseline gap-0.5">
              (
              <MoneyAmount
                value={projection.personalAllowance}
                currency={currency}
                size="sm"
              />
              )
            </dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>
              Less qualifying deductions
              {projection.qualifying.capped ? " (capped)" : ""}
            </dt>
            <dd className="inline-flex items-baseline gap-0.5">
              (
              <MoneyAmount
                value={projection.qualifying.allowableQualifyingDeduction}
                currency={currency}
                size="sm"
              />
              )
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-border/60 pt-2 font-medium">
            <dt>Projected chargeable income</dt>
            <dd>
              <MoneyAmount
                value={projection.projectedChargeableIncome}
                currency={currency}
                size="sm"
                align="end"
              />
            </dd>
          </div>
          {projection.taxByBand.map((band) => (
            <div
              key={band.ratePercent}
              className="flex justify-between gap-4 text-muted-foreground"
            >
              <dt>Tax at {band.ratePercent}%</dt>
              <dd>
                <MoneyAmount
                  value={band.taxAmount}
                  currency={currency}
                  size="sm"
                  align="end"
                />
              </dd>
            </div>
          ))}
          {projection.taxCreditsApplied > 0 ? (
            <div className="flex justify-between gap-4 text-muted-foreground">
              <dt>Less tax credits (reduces tax, not income)</dt>
              <dd className="inline-flex items-baseline gap-0.5">
                (
                <MoneyAmount
                  value={projection.taxCreditsApplied}
                  currency={currency}
                  size="sm"
                />
                )
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-4 border-t border-border/60 pt-2 font-medium">
            <dt>Projected annual tax liability</dt>
            <dd>
              <MoneyAmount
                value={projection.projectedAnnualTaxLiability}
                currency={currency}
                size="sm"
                align="end"
              />
            </dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>Less previous-employer PAYE</dt>
            <dd className="inline-flex items-baseline gap-0.5">
              (
              <MoneyAmount
                value={projection.previousEmployerPaye}
                currency={currency}
                size="sm"
              />
              )
            </dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>Less current-employer PAYE</dt>
            <dd className="inline-flex items-baseline gap-0.5">
              (
              <MoneyAmount
                value={projection.currentEmployerPaye}
                currency={currency}
                size="sm"
              />
              )
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-border/60 pt-2 font-medium">
            <dt>Remaining projected PAYE liability</dt>
            <dd>
              <MoneyAmount
                value={projection.remainingTaxLiability}
                currency={currency}
                size="sm"
                align="end"
              />
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Remaining payroll periods</dt>
            <dd>{projection.periods.remainingPeriods}</dd>
          </div>
          <div className="flex justify-between gap-4 font-medium">
            <dt>Recommended PAYE per remaining period</dt>
            <dd>
              {projection.recommendedPayePerPeriod != null ? (
                <MoneyAmount
                  value={projection.recommendedPayePerPeriod}
                  currency={currency}
                  size="sm"
                  align="end"
                />
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>
      </div>

      {projection.contractRunRate ? (
        <details className="rounded-md border border-border/70 px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Current contract run-rate
          </summary>
          <p className="mt-2 text-xs text-muted-foreground">
            Projected from the current contract. These figures are not actual
            year-to-date earnings, and a non-taxable allowance is not a TD1
            deduction.
          </p>
          <dl className="mt-3 space-y-1.5">
            {(
              [
                ["Monthly basic salary", projection.contractRunRate.monthlyBasic],
                ["Monthly taxable allowances", projection.contractRunRate.monthlyTaxableAllowances],
                ["Monthly non-taxable allowances", projection.contractRunRate.monthlyNonTaxableAllowances],
                ["Projected annual basic salary", projection.contractRunRate.annualBasic],
                ["Projected annual taxable allowances", projection.contractRunRate.annualTaxableAllowances],
                ["Projected annual non-taxable allowances", projection.contractRunRate.annualNonTaxableAllowances],
                ["Projected annual taxable emoluments", projection.contractRunRate.annualPayeEmoluments],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt>{label}</dt>
                <dd>
                  <MoneyAmount value={value} currency={currency} size="sm" align="end" />
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </section>
  );
}
