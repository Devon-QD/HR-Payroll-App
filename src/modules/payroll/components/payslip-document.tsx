import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { CircleAlert } from "lucide-react";

import { MoneyAmount } from "@/src/components/money-amount";
import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { toCents } from "@/src/modules/payroll/lib/money";
import {
  formatPayslipHeaderDate,
  hidePayslipLineDetails,
  payslipDeductionsForDisplay,
  payslipDisplayedDeductionTotal,
  payslipDisplayedNetPay,
  payslipEarningLabelForDisplay,
  payslipEmployerNameForDisplay,
  payslipFrequencyLabel,
  payslipLineSecondaryForDisplay,
  payslipNetPayBank,
  payslipPaidDaysLabel,
  payslipRemainderAccountMask,
  type PayslipLineItem,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import {
  payslipYtdCoverageNote,
  type PayslipYtdBreakdown,
  type PayslipYtdTotals,
} from "@/src/modules/payroll/lib/payslip-ytd";
import type { ProjectedTaxYearPosition } from "@/src/modules/payroll/lib/projected-tax-year-position";

import { PayslipSoftwareAttribution } from "./payslip-software-attribution";

/** More than this, and earnings wrap to a list instead of a squeezed row. */
const HORIZONTAL_EARNINGS_LIMIT = 4;

function Amount({
  amount,
  currency,
  showCurrency = false,
  align = "end",
  className = "",
  ...rest
}: {
  amount: number;
  currency: string;
  showCurrency?: boolean;
  align?: "start" | "end";
  className?: string;
} & Omit<ComponentPropsWithoutRef<"span">, "children" | "className">) {
  return (
    <MoneyAmount
      value={amount}
      currency={currency}
      showCurrency={showCurrency}
      size="sm"
      align={align}
      className={className}
      {...rest}
    />
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[8.5pt] font-medium uppercase tracking-[0.12em] text-paper-ink-muted">
      {children}
    </h2>
  );
}

function paymentMethodLabel(method: string): string {
  switch (method.trim().toUpperCase()) {
    case "CHEQUE":
      return "Cheque";
    case "CASH":
      return "Cash";
    case "BANK_TRANSFER":
      return "Bank transfer";
    default:
      return method.trim();
  }
}

function LineRows({
  lines,
  currency,
  showAnnualTd1,
}: {
  lines: PayslipLineItem[];
  currency: string;
  showAnnualTd1: boolean;
}) {
  return (
    <>
      {lines.map((line, index) => {
        const detail = payslipLineSecondaryForDisplay(line, {
          showAnnualTd1,
        });
        return (
          <div
            key={`${line.label}-${line.amount}-${index}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-[2px]"
            data-payslip-line={line.label}
            data-payslip-line-amount={line.amount}
          >
            <div className="min-w-0">
              <p className="break-words text-[10.5pt] leading-snug text-paper-ink">
                {line.label}
              </p>
              {detail ? (
                <p className="mt-px break-words text-[8pt] leading-snug text-paper-ink-muted">
                  {detail}
                </p>
              ) : null}
            </div>
            <Amount
              amount={line.amount}
              currency={currency}
              className="text-[10.5pt] font-medium text-paper-ink"
            />
          </div>
        );
      })}
    </>
  );
}

function EarningsSummary({
  lines,
  currency,
  grossPay,
  taxableEarnings,
  showTaxable,
}: {
  lines: PayslipLineItem[];
  currency: string;
  grossPay: number;
  taxableEarnings: number;
  showTaxable: boolean;
}) {
  const displayLines = lines.map((line) => ({
    ...line,
    label: payslipEarningLabelForDisplay(line.label),
  }));
  const horizontal =
    displayLines.length > 0 && displayLines.length <= HORIZONTAL_EARNINGS_LIMIT;
  const gross = (
    <div className={horizontal ? "payslip-earnings-gross min-w-0" : "pt-1 text-right"}>
      <p className="text-[8pt] text-paper-ink-muted">Gross earnings</p>
      <p data-payslip-gross={grossPay}>
        <Amount
          amount={grossPay}
          currency={currency}
          className="text-[13pt] font-semibold text-paper-ink-strong"
        />
      </p>
      {showTaxable ? (
        <p
          className="mt-0.5 text-[8pt] text-paper-ink-muted"
          data-payslip-taxable={taxableEarnings}
        >
          Taxable earnings:{" "}
          <Amount
            amount={taxableEarnings}
            currency={currency}
            className="inline text-[8pt] font-medium text-paper-ink-secondary"
          />
        </p>
      ) : null}
    </div>
  );

  return (
    <section className="payslip-earnings relative z-10" data-payslip-earnings="">
      <SectionHeading>Earnings summary · {currency}</SectionHeading>
      {displayLines.length === 0 ? (
        <div className="payslip-earnings-follow">{gross}</div>
      ) : horizontal ? (
        <div
          className="payslip-earnings-row"
          style={{
            gridTemplateColumns: `repeat(${displayLines.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {displayLines.map((line, index) => (
            <div key={`${line.label}-${index}`} className="min-w-0">
              <p className="break-words text-[7.5pt] leading-snug text-paper-ink-muted">
                {line.label}
              </p>
              <Amount
                amount={line.amount}
                currency={currency}
                align="start"
                className="text-[10.5pt] font-medium text-paper-ink"
              />
            </div>
          ))}
          {gross}
        </div>
      ) : (
        <div className="payslip-earnings-follow">
          <LineRows lines={displayLines} currency={currency} showAnnualTd1={false} />
          {gross}
        </div>
      )}
    </section>
  );
}

function ContractNote({
  periods,
  unpaidGapDays,
}: {
  periods: NonNullable<PayslipPreview["contractPeriods"]>;
  unpaidGapDays: number;
}) {
  if (periods.length <= 1 && unpaidGapDays <= 0) {
    return null;
  }
  return (
    <div className="mt-1.5 space-y-0.5 text-[8pt] leading-snug text-paper-ink-note">
      {unpaidGapDays > 0 ? (
        <p>
          {unpaidGapDays} unpaid calendar day{unpaidGapDays === 1 ? "" : "s"}{" "}
          with no contract.
        </p>
      ) : null}
      {periods.map((period) => (
        <p key={`${period.contractId}-${period.startDate}`} className="break-words">
          {period.jobTitle}: {period.startDate} – {period.endDate} · {period.days}/
          {period.periodDays} days
        </p>
      ))}
    </div>
  );
}

function YtdStrip({
  currency,
  ytd,
  ytdBreakdown,
}: {
  currency: string;
  ytd: PayslipYtdTotals;
  ytdBreakdown?: PayslipYtdBreakdown | null;
}) {
  const showPrior = ytdBreakdown != null && ytdBreakdown.prior.recordCount > 0;
  const source = showPrior && ytdBreakdown ? ytdBreakdown.combined : ytd;
  const metrics = [
    { label: "Gross", amount: source.grossPay },
    { label: "Employee NIS", amount: source.nisEmployee },
    { label: "Health surcharge", amount: source.healthSurcharge },
    { label: "PAYE", amount: source.paye },
  ];
  const coverage = payslipYtdCoverageNote(ytd);
  const periodLabel = `${ytd.periodCount} period${ytd.periodCount === 1 ? "" : "s"}`;

  return (
    <section
      className="relative z-10 border-b-[0.5pt] border-paper-rule px-4 py-1.5"
      data-payslip-ytd=""
    >
      <div data-payslip-ytd-row="" className="payslip-ytd-row">
        <p data-payslip-ytd-title="" className="payslip-ytd-title">
          Year to date · {ytd.year}
          {showPrior ? (
            <span className="payslip-ytd-prior">Includes prior employer</span>
          ) : null}
        </p>
        {metrics.map((metric) => (
          <span key={metric.label} className="payslip-ytd-metric" data-payslip-ytd-metric="">
            <span className="payslip-ytd-label">{metric.label}</span>
            <Amount
              amount={metric.amount}
              currency={currency}
              align="start"
              data-payslip-ytd-amount=""
              className="payslip-ytd-amount"
            />
          </span>
        ))}
        <span data-payslip-ytd-periods="" className="payslip-ytd-periods">
          {coverage ?? periodLabel}
        </span>
      </div>
    </section>
  );
}

/**
 * Official payslip shared by screen, print, PDF, and batch.
 * Amounts are the stored preview figures. This component does not calculate pay.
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
  ytd?: PayslipYtdTotals | null;
  ytdBreakdown?: PayslipYtdBreakdown | null;
  projectedTaxYearPosition?: ProjectedTaxYearPosition | null;
  showWarnings?: boolean;
  isOfficial?: boolean;
}) {
  const { currency } = payslip;
  const position = meta.jobTitle?.trim() || "";
  const unit = meta.departmentName?.trim() || "";
  const roleLine = [position, unit].filter(Boolean).join(" · ");
  const deductionGroups = payslipDeductionsForDisplay(
    hidePayslipLineDetails(payslip.deductions, meta.lineDetails),
  );
  const employeeDeductionTotal = payslipDisplayedDeductionTotal(payslip.deductions);
  const displayedNetPay = payslipDisplayedNetPay({
    grossPay: payslip.grossPay,
    deductions: payslip.deductions,
  });
  const netPayBank = payslipNetPayBank(payslip.bankDistribution);
  const employerName = payslipEmployerNameForDisplay({
    organizationName: meta.organizationName,
    legalName: meta.legalName,
    shortName: meta.shortName,
    organizationCode: meta.organizationCode,
  });
  const paidDays = payslipPaidDaysLabel({
    periodStart: meta.payPeriodStart,
    periodEnd: meta.payPeriodEnd,
    asOf: payslip.period.asOf,
    payFrequency: payslip.period.payFrequency,
    coverageStarts: (payslip.contractPeriods ?? []).map(
      (period) => period.startDate,
    ),
  });
  const frequency = payslipFrequencyLabel(payslip.period.payFrequency);
  const frequencyLine = [frequency, currency].filter(Boolean).join(" · ");
  const showAnnualTd1 = meta.showAnnualTd1Deductions !== false;
  const showAttribution = meta.showSoftwareAttribution !== false;
  const printFormat = meta.printFormat === "compact" ? "compact" : "standard";
  const paymentDate =
    meta.showPaymentDate === true
      ? formatPayslipHeaderDate(meta.paymentDate)
      : null;
  const identityLine = [
    payslip.employee.nisNumber?.trim()
      ? `NIS ${payslip.employee.nisNumber.trim()}`
      : null,
    payslip.employee.birNumber?.trim()
      ? `BIR ${payslip.employee.birNumber.trim()}`
      : null,
  ]
    .filter((part): part is string => part != null)
    .join(" · ");
  const showTaxable =
    meta.showTaxableWhenEqual === true ||
    toCents(payslip.monthlyTaxableEarnings) !== toCents(payslip.grossPay);
  const watermarkSrc =
    meta.watermarkSrc === undefined
      ? "/branding/payslip-watermark.png"
      : meta.watermarkSrc;
  const remainderMask =
    meta.lineDetails?.netPayAccount === false
      ? null
      : payslipRemainderAccountMask(netPayBank?.accountNumberMasked);
  const reference = meta.payslipReference?.trim() || null;
  const payeLine = payslip.deductions.find(
    (line) =>
      line.label.trim().toLowerCase() === "paye" ||
      line.label.trim().toLowerCase() === "paye (income tax)",
  );
  const nisLine = payslip.deductions.find(
    (line) => line.label.trim().toLowerCase() === "nis (employee)",
  );

  return (
    <>
      {showWarnings && !isOfficial && payslip.warnings.length > 0 ? (
        <section
          role="status"
          className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 print:hidden"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-foreground" />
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

      <div data-payslip-density={printFormat}>
      <article
        data-payslip-document=""
        className="relative min-w-0 bg-white text-paper-ink-strong print:overflow-visible"
      >
        <div
          data-payslip-band="header"
          className="border-b-[0.5pt] border-paper-rule px-4 py-2.5"
        >
          <div className="flex items-start justify-between gap-6">
            <div className="min-w-0 flex-1">
              {meta.logoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- org logo, print fidelity
                <img
                  src={meta.logoSrc}
                  alt=""
                  data-payslip-logo=""
                  className="mb-1 max-h-10 max-w-[32mm] object-contain object-left"
                />
              ) : null}
              <p className="break-words text-[12pt] font-semibold leading-snug">
                {employerName}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[8.5pt] font-medium uppercase tracking-[0.14em] text-paper-ink-muted">
                Payslip
              </p>
              <p className="text-[12pt] font-semibold leading-snug">
                {payslip.period.label}
              </p>
              {frequencyLine ? (
                <p className="text-[8pt] text-paper-ink-muted">{frequencyLine}</p>
              ) : null}
            </div>
          </div>
        </div>

        <section
          data-payslip-band="employee"
          className="border-b-[0.5pt] border-paper-rule px-4 py-2"
        >
          <div className="flex items-start justify-between gap-6">
            <div className="min-w-0 flex-1">
              <p className="break-words text-[12pt] font-semibold leading-snug">
                {payslip.employee.displayName}
              </p>
              {roleLine ? (
                <p
                  data-payslip-role=""
                  className="mt-0.5 break-words text-[8.5pt] leading-snug text-paper-ink-muted"
                >
                  {roleLine}
                </p>
              ) : null}
            </div>
            <div className="min-w-0 max-w-[48%] text-right">
              <p className="text-[8pt] font-medium uppercase tracking-[0.12em] text-paper-ink-muted">
                Pay period
              </p>
              {paidDays ? (
                <p className="break-words text-[10.5pt] font-medium leading-snug">
                  {paidDays}
                </p>
              ) : null}
              {identityLine ? (
                <p className="mt-0.5 break-words text-[8pt] leading-snug text-paper-ink-muted">
                  {identityLine}
                </p>
              ) : null}
              {paymentDate ? (
                <p className="mt-0.5 text-[8pt] text-paper-ink-muted">
                  Payment date {paymentDate}
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <div className="relative">
          {watermarkSrc ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-[8%] inset-y-[3%] z-0 flex items-center justify-center"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- org watermark for print fidelity */}
              <img
                src={watermarkSrc}
                alt=""
                data-payslip-watermark=""
                className="h-full max-h-full w-full max-w-full object-contain opacity-[0.08] grayscale print:opacity-[0.08]"
              />
            </div>
          ) : null}

        <EarningsSummary
          lines={payslip.earnings}
          currency={currency}
          grossPay={payslip.grossPay}
          taxableEarnings={payslip.monthlyTaxableEarnings}
          showTaxable={showTaxable}
        />
        {(payslip.contractPeriods ?? []).length > 1 ||
        (payslip.unpaidGapDays ?? 0) > 0 ? (
          <div className="relative z-10 border-b-[0.5pt] border-paper-rule px-4 py-1.5">
            <ContractNote
              periods={payslip.contractPeriods ?? []}
              unpaidGapDays={payslip.unpaidGapDays ?? 0}
            />
          </div>
        ) : null}

        <section
          className="relative z-10 border-b-[0.5pt] border-paper-rule px-4 py-2"
          data-payslip-deductions={employeeDeductionTotal}
          data-payslip-paye={payeLine?.amount ?? ""}
          data-payslip-nis={nisLine?.amount ?? ""}
        >
          <div className="relative z-10">
            <SectionHeading>Statutory deductions</SectionHeading>
            {deductionGroups.statutory.length > 0 ? (
              <div className="mt-1">
                <LineRows
                  lines={deductionGroups.statutory}
                  currency={currency}
                  showAnnualTd1={showAnnualTd1}
                />
              </div>
            ) : (
              <p className="mt-1 text-[8pt] text-paper-ink-muted">None</p>
            )}
            <div className="mt-2">
              <SectionHeading>Authorised and other deductions</SectionHeading>
              {deductionGroups.voluntary.length > 0 ? (
                <div className="mt-1">
                  <LineRows
                    lines={deductionGroups.voluntary}
                    currency={currency}
                    showAnnualTd1={false}
                  />
                </div>
              ) : (
                <p className="mt-1 text-[8pt] text-paper-ink-muted">None</p>
              )}
            </div>
            <div
              data-payslip-total=""
              className="payslip-total-row mt-2 border-t-[0.5pt] border-paper-rule-strong pt-1"
            >
              <p className="payslip-total-label">Total deductions</p>
              <Amount
                amount={employeeDeductionTotal}
                currency={currency}
                align="start"
                data-payslip-total-amount=""
                className="payslip-total-amount"
              />
            </div>
          </div>
        </section>

        <section className="payslip-net-block relative z-10 border-b-[0.5pt] border-paper-rule px-4 py-2">
          <div className="flex items-start justify-between gap-6">
            <div className="min-w-0 flex-1">
              <p className="text-[8pt] font-medium uppercase tracking-[0.12em] text-paper-ink-muted">
                Payment destination
              </p>
              <p className="mt-0.5 break-words text-[10.5pt] font-medium leading-snug">
                {netPayBank?.bankName ??
                  paymentMethodLabel(payslip.period.paymentMethod)}
              </p>
              {remainderMask ? (
                <p className="text-[8pt] text-paper-ink-muted" data-payslip-account-mask="">
                  {remainderMask}
                </p>
              ) : null}
            </div>
            <div className="shrink-0 text-right" data-payslip-net={displayedNetPay}>
              <p className="text-[8pt] font-medium uppercase tracking-[0.12em] text-paper-ink-muted">
                Net pay
              </p>
              <Amount
                amount={displayedNetPay}
                currency={currency}
                showCurrency
                className="text-[16pt] font-semibold leading-none text-paper-ink-strong"
              />
            </div>
          </div>
        </section>

        {reference ? (
          <div
            data-payslip-band="reference"
            className="relative z-10 px-4 py-2 text-[7.5pt] leading-snug text-paper-ink-muted"
          >
            <p className="break-words">Reference {reference}</p>
          </div>
        ) : null}

        {ytd ? (
          <YtdStrip currency={currency} ytd={ytd} ytdBreakdown={ytdBreakdown} />
        ) : null}
        </div>
      </article>

      {showAttribution ? <PayslipSoftwareAttribution /> : null}
      </div>
    </>
  );
}
