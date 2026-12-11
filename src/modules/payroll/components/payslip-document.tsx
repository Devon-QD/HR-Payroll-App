import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";

import { MoneyAmount } from "@/src/components/money-amount";
import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import {
  findPayslipMetaAllowanceAmount,
  formatPayslipHeaderDate,
  isPayslipEarningsTableLine,
  payslipDeductionsForDisplay,
  payslipDisplayedDeductionTotal,
  payslipDisplayedNetPay,
  payslipEmployerNameForDisplay,
  payslipLineDetailForDisplay,
  payslipPayPeriodLabel,
  payslipSalaryAllocationLines,
  type PayslipLineItem,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import type { PayslipYtdBreakdown, PayslipYtdTotals } from "@/src/modules/payroll/lib/payslip-ytd";
import type { ProjectedTaxYearPosition } from "@/src/modules/payroll/lib/projected-tax-year-position";

function Amount({
  amount,
  currency,
  showCurrency = false,
  className = "",
}: {
  amount: number;
  currency: string;
  showCurrency?: boolean;
  className?: string;
}) {
  return (
    <MoneyAmount
      value={amount}
      currency={currency}
      showCurrency={showCurrency}
      size="sm"
      align="end"
      className={className}
    />
  );
}


function YtdMetricStrip({
  currency,
  metrics,
}: {
  currency: string;
  metrics: Array<{ label: string; amount: number }>;
}) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground print:gap-x-2 print:text-[9px]">
      {metrics.map((metric) => (
        <span key={metric.label} className="inline-flex items-baseline gap-1">
          {metric.label}{" "}
          <MoneyAmount
            value={metric.amount}
            currency={currency}
            size="sm"
            className="text-[11px] font-medium text-foreground print:text-[9px]"
          />
        </span>
      ))}
    </div>
  );
}

function YtdSection({
  currency,
  ytd,
  ytdBreakdown,
}: {
  currency: string;
  ytd: PayslipYtdTotals;
  ytdBreakdown?: PayslipYtdBreakdown | null;
}) {
  const showPrior =
    ytdBreakdown != null && ytdBreakdown.prior.recordCount > 0;

  const metrics = showPrior && ytdBreakdown
    ? [
        { label: "Gross", amount: ytdBreakdown.combined.grossPay },
        { label: "NIS", amount: ytdBreakdown.combined.nisEmployee },
        {
          label: "Health Surcharge",
          amount: ytdBreakdown.combined.healthSurcharge,
        },
        { label: "PAYE", amount: ytdBreakdown.combined.paye },
      ]
    : [
        { label: "Gross", amount: ytd.grossPay },
        { label: "NIS", amount: ytd.nisEmployee },
        { label: "Health Surcharge", amount: ytd.healthSurcharge },
        { label: "PAYE", amount: ytd.paye },
      ];

  const periodLabel =
    ytd.periodCount > 0
      ? `(${ytd.periodCount} period${ytd.periodCount === 1 ? "" : "s"})`
      : "(this slip)";

  return (
    <section className="border-b border-border/70 px-3 py-2 sm:px-4 print:px-2.5 print:py-0.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 print:gap-y-0">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground print:text-[8px]">
          Year to date · {ytd.year}
          {showPrior ? (
            <span className="ml-1.5 font-normal normal-case tracking-normal">
              (includes prior employer)
            </span>
          ) : (
            <span className="ml-1.5 font-normal normal-case tracking-normal">
              {periodLabel}
            </span>
          )}
        </p>
        <YtdMetricStrip currency={currency} metrics={metrics} />
      </div>
    </section>
  );
}

function LineRows({
  lines,
  currency,
}: {
  lines: PayslipLineItem[];
  currency: string;
}) {
  return (
    <>
      {lines.map((line, index) => {
        const detail = payslipLineDetailForDisplay(line.detail);
        return (
        <tr
          key={`${line.label}-${line.amount}-${index}`}
          className="border-b border-border/40 last:border-0"
        >
          <td className="px-3 py-1.5 align-top print:px-2.5 print:py-px sm:px-4">
            <p className="text-sm font-medium leading-snug text-foreground print:text-[10px]">
              {line.label}
            </p>
            {detail ? (
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground print:mt-0 print:text-[8px]">
                {detail}
              </p>
            ) : null}
          </td>
          <td className="px-3 py-1.5 text-right align-top text-sm print:px-2.5 print:py-px print:text-[10px] sm:px-4">
            <Amount amount={line.amount} currency={currency} />
          </td>
        </tr>
        );
      })}
    </>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground print:text-[9px]">
      {children}
    </h2>
  );
}

function DeductionGroupHeading({ children }: { children: ReactNode }) {
  return (
    <p className="px-3 pt-1.5 pb-0.5 text-[10px] font-medium text-muted-foreground sm:px-4 print:px-2.5 print:pt-px print:text-[8px]">
      {children}
    </p>
  );
}

function LinesTable({
  lines,
  currency,
  emptyLabel,
}: {
  lines: PayslipLineItem[];
  currency: string;
  emptyLabel: string;
}) {
  if (lines.length === 0) {
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground sm:px-4 print:px-2.5 print:py-0.5">
        {emptyLabel}
      </p>
    );
  }

  return (
    <table className="w-full text-sm">
      <tbody>
        <LineRows lines={lines} currency={currency} />
      </tbody>
    </table>
  );
}

function MetaItem({
  label,
  value,
  truncate = true,
}: {
  label: string;
  value: ReactNode;
  truncate?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground print:text-[8px]">
        {label}
      </p>
      <div
        className={
          truncate
            ? "mt-0.5 truncate text-sm font-medium leading-tight text-foreground print:mt-0 print:text-[10px]"
            : "mt-0.5 text-sm font-medium leading-tight text-foreground print:mt-0 print:text-[10px]"
        }
      >
        {value}
      </div>
    </div>
  );
}

function TotalRow({
  label,
  amount,
  currency,
  emphasize = false,
}: {
  label: string;
  amount: number;
  currency: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={
        emphasize
          ? "flex flex-nowrap items-baseline justify-between gap-3 border-t border-border/70 bg-muted/20 px-3 py-1.5 print:bg-transparent print:px-2.5 print:py-0.5 sm:px-4"
          : "flex flex-nowrap items-baseline justify-between gap-3 border-t border-border/60 px-3 py-1.5 print:px-2.5 print:py-0.5 sm:px-4"
      }
    >
      <p
        className={
          emphasize
            ? "shrink-0 text-sm font-semibold text-foreground print:text-[10px]"
            : "shrink-0 text-sm text-foreground print:text-[10px]"
        }
      >
        {label}
      </p>
      <Amount
        amount={amount}
        currency={currency}
        showCurrency
        className={
          emphasize
            ? "w-auto shrink-0 text-sm font-semibold text-foreground print:text-[10px]"
            : "w-auto shrink-0 text-sm font-medium text-foreground print:text-[10px]"
        }
      />
    </div>
  );
}

function ContractPeriodsBreakdown({
  currency,
  periods,
  unpaidGapDays,
  health,
}: {
  currency: string;
  periods: NonNullable<PayslipPreview["contractPeriods"]>;
  unpaidGapDays: number;
  health: PayslipPreview["health"];
}) {
  if (periods.length === 0 && unpaidGapDays <= 0) {
    return null;
  }

  return (
    <div className="rounded-md border border-border/70 bg-background/80 px-2.5 py-2 print:px-1.5 print:py-1">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground print:text-[8px]">
        Contract periods this month
      </p>
      {unpaidGapDays > 0 ? (
        <p className="mt-1 text-[11px] text-muted-foreground print:text-[9px]">
          {unpaidGapDays} unpaid calendar day{unpaidGapDays === 1 ? "" : "s"}{" "}
          with no contract (not paid).
        </p>
      ) : null}
      <div className="mt-2 space-y-2 print:mt-1 print:space-y-1">
        {periods.map((period) => (
          <div
            key={`${period.contractId}-${period.startDate}`}
            className="rounded border border-border/60 px-2 py-1.5 print:px-1 print:py-0.5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className="text-xs font-medium text-foreground print:text-[9px]">
                {period.jobTitle}
              </p>
              <p className="text-[11px] tabular-nums text-muted-foreground print:text-[8px]">
                {period.startDate} → {period.endDate} · {period.days}/
                {period.periodDays} days
              </p>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] sm:grid-cols-4 print:mt-0.5 print:text-[8px]">
              <span className="inline-flex flex-wrap items-baseline gap-1">
                Rate
                <MoneyAmount
                  value={period.monthlyRate}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-1">
                Salary
                <MoneyAmount
                  value={period.baseSalary}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-1">
                Gross
                <MoneyAmount
                  value={period.grossPay}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-1">
                Taxable
                <MoneyAmount
                  value={period.taxableEarnings}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-1">
                PAYE
                <MoneyAmount
                  value={period.allocatedPaye}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
              <span className="inline-flex flex-wrap items-baseline gap-1">
                NIS
                <MoneyAmount
                  value={period.allocatedNisEmployee}
                  currency={currency}
                  size="sm"
                  className="text-[11px] font-medium text-foreground print:text-[8px]"
                />
              </span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] text-muted-foreground print:mt-0.5 print:text-[8px]">
        PAYE and NIS above are this period’s amounts. Health Surcharge is the
        standard weekly rate for weeks worked
        {health && !health.exempt ? (
          <>
            {" "}
            (
            <MoneyAmount
              value={health.weeklyAmount}
              size="sm"
              className="inline text-[10px] print:text-[8px]"
            />
            /wk × {health.weeksInPeriod} ={" "}
            <MoneyAmount
              value={health.periodAmount}
              currency={currency}
              size="sm"
              className="inline text-[10px] print:text-[8px]"
            />
            ).
          </>
        ) : (
          "."
        )}
      </p>
    </div>
  );
}

/**
 * Official / preview payslip surface shared by screen, print, and batch print.
 * Annual PAYE projection stays on its dedicated tax-year views — not here.
 */
export function PayslipDocument({
  payslip,
  meta,
  ytd = null,
  ytdBreakdown = null,
  projectedTaxYearPosition: _projectedTaxYearPosition = null,
  showWarnings = true,
  isOfficial = false,
}: {
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  /** Year-to-date totals (prior posted + this slip/preview). */
  ytd?: PayslipYtdTotals | null;
  /** Prior / this-employer / combined split when prior exists — shown as one YTD strip. */
  ytdBreakdown?: PayslipYtdBreakdown | null;
  /**
   * Kept for call-site compatibility. Not rendered on the payslip —
   * use the annual PAYE projection worksheet instead.
   */
  projectedTaxYearPosition?: ProjectedTaxYearPosition | null;
  /** When false, suppresses the preview warnings block (e.g. on the main preview page). */
  showWarnings?: boolean;
  /** Posted payslip — hide preview banner and show official footer. */
  isOfficial?: boolean;
}) {
  const { currency } = payslip;
  const position = meta.jobTitle?.trim() || "—";

  const deductionGroups = payslipDeductionsForDisplay(payslip.deductions);
  const employeeDeductionTotal = payslipDisplayedDeductionTotal(
    payslip.deductions,
  );
  const displayedNetPay = payslipDisplayedNetPay({
    grossPay: payslip.grossPay,
    deductions: payslip.deductions,
  });
  const salaryAllocation = payslipSalaryAllocationLines(
    payslip.bankDistribution,
  );
  const employerName = payslipEmployerNameForDisplay({
    organizationName: meta.organizationName,
    legalName: meta.legalName,
    shortName: meta.shortName,
    organizationCode: meta.organizationCode,
  });
  const payPeriodLabel = payslipPayPeriodLabel({
    periodStart: meta.payPeriodStart,
    periodEnd: meta.payPeriodEnd,
    asOf: payslip.period.asOf,
    payFrequency: payslip.period.payFrequency,
  });
  const paymentDateLabel = formatPayslipHeaderDate(meta.paymentDate);
  const payslipReference = meta.payslipReference?.trim() || null;
  const headerFacts = [
    payPeriodLabel ? { label: "Pay period", value: payPeriodLabel } : null,
    paymentDateLabel ? { label: "Payment date", value: paymentDateLabel } : null,
    payslipReference
      ? { label: "Payslip reference", value: payslipReference }
      : null,
  ].filter((fact): fact is { label: string; value: string } => fact != null);
  const salaryAmount =
    findPayslipMetaAllowanceAmount(payslip.earnings, "salary") ??
    (payslip.baseSalary > 0 ? payslip.baseSalary : undefined);
  const travellingAmount = findPayslipMetaAllowanceAmount(
    payslip.earnings,
    "travel",
  );
  const phoneAmount = findPayslipMetaAllowanceAmount(payslip.earnings, "phone");
  const contractPeriods = payslip.contractPeriods ?? [];
  const hasMultipleContractPeriods = contractPeriods.length > 1;
  const earningsAboveGross = payslip.earnings.filter((line) =>
    isPayslipEarningsTableLine(line, payslip.earnings),
  );
  const watermarkSrc =
    meta.watermarkSrc === undefined
      ? "/branding/payslip-watermark.png"
      : meta.watermarkSrc;

  return (
    <>
      {showWarnings && !isOfficial && payslip.warnings.length > 0 ? (
        <section
          role="status"
          className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 print:hidden"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-foreground print:text-foreground" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                Preview warnings
              </p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {payslip.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      ) : null}

      <article className="relative min-w-0 overflow-x-auto overflow-y-visible rounded-xl border border-border/80 bg-background print:overflow-visible print:rounded-none print:border print:border-border">
        {/* Soft org mark — behind slip content; stays subtle on screen and print. */}
        {watermarkSrc ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden print:opacity-100"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- org watermark for print fidelity */}
            <img
              src={watermarkSrc}
              alt=""
              className="max-h-[72%] max-w-[78%] object-contain opacity-[0.07] print:opacity-[0.08]"
            />
          </div>
        ) : null}
        <div className="relative z-10">
        <header className="border-b border-border/70 bg-muted/25 px-4 py-3 sm:px-5 print:bg-transparent print:px-2.5 print:py-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 print:gap-y-0.5">
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground print:text-[8px]">
                Employer
              </p>
              <p className="mt-0.5 text-base font-semibold tracking-tight text-foreground sm:text-lg print:mt-0 print:text-xs">
                {employerName}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary print:text-[8px]">
                Payslip
              </p>
              <p className="mt-0.5 text-sm font-semibold text-foreground sm:text-base print:mt-0 print:text-xs">
                {payslip.period.label}
              </p>
              <p className="text-[11px] text-muted-foreground print:text-[9px]">
                {payslip.period.payFrequency} · {currency}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3 print:mt-1 print:space-y-1 print:pt-1">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 print:grid-cols-4 print:gap-1">
              <MetaItem label="Employee" value={payslip.employee.displayName} />
              <MetaItem label="Position" value={position} />
              <MetaItem
                label="NIS NO."
                value={payslip.employee.nisNumber ?? "—"}
              />
              <MetaItem
                label="BIR NO."
                value={payslip.employee.birNumber ?? "—"}
              />
            </div>
            {headerFacts.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 print:grid-cols-4 print:gap-1">
                {headerFacts.map((fact) => (
                  <MetaItem
                    key={fact.label}
                    label={fact.label}
                    value={fact.value}
                    truncate={false}
                  />
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 print:grid-cols-4 print:gap-1">
              <MetaItem
                label={hasMultipleContractPeriods ? "Salary (total)" : "Salary"}
                value={
                  salaryAmount != null ? (
                    <MoneyAmount
                      value={salaryAmount}
                      currency={currency}
                      size="sm"
                    />
                  ) : (
                    "—"
                  )
                }
              />
              <MetaItem
                label="Travelling"
                value={
                  travellingAmount != null ? (
                    <MoneyAmount
                      value={travellingAmount}
                      currency={currency}
                      size="sm"
                    />
                  ) : (
                    "—"
                  )
                }
              />
              <MetaItem
                label="Phone"
                value={
                  phoneAmount != null ? (
                    <MoneyAmount
                      value={phoneAmount}
                      currency={currency}
                      size="sm"
                    />
                  ) : (
                    "—"
                  )
                }
              />
              <MetaItem
                label="Taxable earnings"
                value={
                  <MoneyAmount
                    value={payslip.monthlyTaxableEarnings}
                    currency={currency}
                    size="sm"
                  />
                }
              />
            </div>
            {hasMultipleContractPeriods || (payslip.unpaidGapDays ?? 0) > 0 ? (
              <ContractPeriodsBreakdown
                currency={currency}
                periods={contractPeriods}
                unpaidGapDays={payslip.unpaidGapDays ?? 0}
                health={payslip.health}
              />
            ) : null}
          </div>
        </header>

        <section className="border-b border-border/70">
          {earningsAboveGross.length > 0 ? (
            <LinesTable
              lines={earningsAboveGross}
              currency={currency}
              emptyLabel=""
            />
          ) : null}
          <TotalRow
            label="Gross pay"
            amount={payslip.grossPay}
            currency={currency}
            emphasize
          />
        </section>

        <section className="border-b border-border/70">
          <div className="border-b border-border/60 px-3 py-1.5 sm:px-4 print:px-2.5 print:py-0.5">
            <SectionTitle>Deductions</SectionTitle>
          </div>
          {deductionGroups.statutory.length > 0 ? (
            <>
              <DeductionGroupHeading>Statutory</DeductionGroupHeading>
              <LinesTable
                lines={deductionGroups.statutory}
                currency={currency}
                emptyLabel=""
              />
            </>
          ) : null}
          {deductionGroups.voluntary.length > 0 ? (
            <>
              <DeductionGroupHeading>
                Voluntary / other authorised
              </DeductionGroupHeading>
              <LinesTable
                lines={deductionGroups.voluntary}
                currency={currency}
                emptyLabel=""
              />
            </>
          ) : null}
          {deductionGroups.statutory.length === 0 &&
          deductionGroups.voluntary.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground sm:px-4 print:px-2.5 print:py-0.5">
              No employee deductions calculated.
            </p>
          ) : null}
          <TotalRow
            label="Total deductions"
            amount={employeeDeductionTotal}
            currency={currency}
            emphasize
          />
        </section>

        <section className="border-b border-border/70">
          {salaryAllocation.length > 0 ? (
            <>
              <div className="border-b border-border/60 px-3 py-1.5 sm:px-4 print:px-2.5 print:py-0.5">
                <SectionTitle>Salary allocation</SectionTitle>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {salaryAllocation.map((line) => (
                    <tr
                      key={`${line.bankName}-${line.accountNumberMasked ?? ""}-${line.amount}`}
                      className="border-b border-border/40 last:border-0"
                    >
                      <td className="px-3 py-1.5 align-top print:px-2.5 print:py-px sm:px-4">
                        <p className="text-sm font-medium leading-snug text-foreground print:text-[10px]">
                          {line.bankName}
                        </p>
                        {line.accountNumberMasked ? (
                          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground print:mt-0 print:text-[8px]">
                            {line.accountNumberMasked}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5 text-right align-top text-sm print:px-2.5 print:py-px print:text-[10px] sm:px-4">
                        <Amount amount={line.amount} currency={currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
          <div className="border-t border-primary/20 bg-primary/5 px-3 py-2.5 print:border-border print:bg-transparent print:px-2.5 print:py-1 sm:px-4">
            <div className="flex flex-nowrap items-center justify-between gap-4">
              <p className="shrink-0 text-sm font-semibold text-foreground print:text-[10px]">
                Net pay
              </p>
              <MoneyAmount
                value={displayedNetPay}
                currency={currency}
                size="lg"
                align="end"
                className="w-auto shrink-0 sm:text-3xl print:text-base"
              />
            </div>
          </div>
        </section>

        {ytd ? (
          <YtdSection
            currency={currency}
            ytd={ytd}
            ytdBreakdown={ytdBreakdown}
          />
        ) : null}
        </div>
      </article>
    </>
  );
}
