"use client";

import {
  useDeferredValue,
  useId,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Copy, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import {
  calculatePay,
  missingCalculatorRates,
  parseCalculatorAmount,
  solveNetToGross,
  type CalculatorEmployerCost,
  type CalculatorInput,
  type CalculatorResult,
} from "@/src/modules/payroll/lib/payroll-calculator";

type Mode = "gross" | "net" | "employer";

const MODES: Array<{ value: Mode; label: string }> = [
  { value: "gross", label: "Gross to net" },
  { value: "net", label: "Net to gross" },
  { value: "employer", label: "Employer cost" },
];

type AmountField =
  | "basicSalary"
  | "targetNet"
  | "taxableAllowances"
  | "nonTaxableAllowances"
  | "otherDeductions"
  | "pensionAnnual"
  | "otherApprovedAnnual"
  | "employerBenefits"
  | "gratuityPercent"
  | "age";

const FIELD_MAXIMUM: Partial<Record<AmountField, number>> = {
  gratuityPercent: 100,
  age: 120,
};

const EMPTY_FIELDS: Record<AmountField, string> = {
  basicSalary: "",
  targetNet: "",
  taxableAllowances: "",
  nonTaxableAllowances: "",
  otherDeductions: "",
  pensionAnnual: "",
  otherApprovedAnnual: "",
  employerBenefits: "",
  gratuityPercent: "",
  age: "",
};

const EMPTY_FLAGS = {
  td1OnFile: true,
  nonTaxableCountsForNis: false,
  receivingNisRetirementBenefit: false,
};

const SIMULATION_LABEL = "Payroll Simulation — For Reference Purposes";

function parseField(field: AmountField, value: string): number | null {
  const parsed = parseCalculatorAmount(value, FIELD_MAXIMUM[field]);
  return field === "age" && parsed != null && !Number.isInteger(parsed) ? null : parsed;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function Row({
  label,
  value,
  strong,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  hint?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-1.5 text-sm",
        strong && "border-t border-border pt-2 font-semibold text-heading",
      )}
    >
      <dt className="min-w-0">
        {label}
        {hint ? (
          <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
        ) : null}
      </dt>
      <dd className="shrink-0 text-right tabular-nums">{value}</dd>
    </div>
  );
}

function Disclosure({
  title,
  children,
  open,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="group border-t border-border/70" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-2.5 text-sm font-medium text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        {title}
      </summary>
      <div className="pb-4 pl-5.5">{children}</div>
    </details>
  );
}

function summaryText(
  result: CalculatorResult,
  monthLabel: string,
  ratesLabel: string,
  td1OnFile: boolean,
): string {
  const lines: Array<[string, string]> = [
    ["Basic salary", formatMoney(result.basicSalary)],
    ["Gross pay", formatMoney(result.grossPay)],
    ["PAYE", formatMoney(result.paye)],
    ["NIS (employee)", formatMoney(result.nisEmployee)],
    ["Health Surcharge", formatMoney(result.healthSurcharge)],
    ["Other deductions", formatMoney(result.otherDeductions)],
    ["Net pay", formatMoney(result.netPay)],
    ["NIS (employer)", formatMoney(result.employerMonth.employerNis)],
    ["Total employer cost", formatMoney(result.employerMonth.total)],
  ];
  return [
    SIMULATION_LABEL,
    monthLabel,
    ...lines.map(([label, value]) => `${label}: ${value}`),
    `TD1 on file: ${td1OnFile ? "Yes" : "No"}`,
    `Rates: ${ratesLabel}`,
    "Assumes a full year on the same monthly pay.",
  ].join("\n");
}

function EmployerCostTable({
  month,
  year,
}: {
  month: CalculatorEmployerCost;
  year: CalculatorEmployerCost;
}) {
  const rows: Array<{ key: keyof CalculatorEmployerCost; label: string; strong?: boolean }> = [
    { key: "gross", label: "Gross pay" },
    { key: "employerNis", label: "NIS (employer)" },
    { key: "benefits", label: "Employer-paid benefits" },
    { key: "cash", label: "Paid out", strong: true },
    { key: "gratuity", label: "Gratuity set aside" },
    { key: "total", label: "Total employer cost", strong: true },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="py-1.5 text-left font-medium">Cost</th>
            <th scope="col" className="py-1.5 pl-3 text-right font-medium">This month</th>
            <th scope="col" className="py-1.5 pl-3 text-right font-medium">Full year</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, strong }) => (
            <tr
              key={key}
              className={cn(
                "border-t border-border/60",
                strong && "font-semibold text-heading",
              )}
            >
              <th
                scope="row"
                className={cn("py-1.5 text-left", strong ? "font-semibold" : "font-normal")}
              >
                {label}
              </th>
              <td className="py-1.5 pl-3 text-right tabular-nums">{formatMoney(month[key])}</td>
              <td className="py-1.5 pl-3 text-right tabular-nums">{formatMoney(year[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PayeWorking({ result }: { result: CalculatorResult }) {
  const paye = result.payslip.paye;
  if (!paye) return <p className="text-sm text-muted-foreground">No taxable pay.</p>;
  const other = paye.td1?.otherEligibleDeductions ?? 0;
  return (
    <dl>
      <Row
        label="Annual taxable pay"
        hint={`${formatMoney(result.payslip.monthlyTaxableEarnings)} × 12`}
        value={formatMoney(paye.annualTaxableIncome)}
      />
      <Row label="Less personal allowance" value={formatMoney(paye.personalAllowance)} />
      <Row
        label="Less allowable NIS"
        hint={`From ${formatMoney(paye.employeeNisAnnual)} employee NIS for the year`}
        value={formatMoney(paye.nisDeductible)}
      />
      {other > 0 ? (
        <Row label="Less pension and approved deductions" value={formatMoney(other)} />
      ) : null}
      <Row label="Chargeable income" value={formatMoney(paye.chargeableIncome)} strong />
      <Row label="Annual tax" value={formatMoney(paye.annualTax)} />
      <Row label="PAYE this month" hint="Annual tax ÷ 12" value={formatMoney(result.paye)} strong />
      <Row
        label="Effective tax rate"
        hint="Annual tax as a share of annual taxable pay"
        value={percent(result.effectiveTaxRate)}
      />
    </dl>
  );
}

function NisWorking({ result }: { result: CalculatorResult }) {
  const { nis, health, monthlyNisAssessableEarnings } = result.payslip;
  if (!nis) return <p className="text-sm text-muted-foreground">No pay that counts for NIS.</p>;
  const weeks = `${nis.weeksInPeriod} weeks (Mondays in the month)`;
  return (
    <dl>
      <Row label="Pay that counts for NIS" value={formatMoney(monthlyNisAssessableEarnings)} />
      <Row
        label="Earnings class"
        value={nis.belowMinimum ? "Below the lowest class" : (nis.classCode ?? "Exempt")}
      />
      <Row
        label="Employee NIS"
        hint={`${formatMoney(nis.employeeWeekly)} × ${weeks}`}
        value={formatMoney(result.nisEmployee)}
      />
      <Row
        label="Employer NIS"
        hint={`${formatMoney(nis.category === "CLASS_Z" ? nis.classZEmployerWeekly : nis.employerWeekly)} × ${weeks}`}
        value={formatMoney(result.employerMonth.employerNis)}
      />
      {health ? (
        <Row
          label="Health Surcharge"
          hint={
            health.exempt
              ? "Exempt at this age"
              : `${formatMoney(health.weeklyAmount)} × ${weeks}`
          }
          value={formatMoney(result.healthSurcharge)}
        />
      ) : null}
    </dl>
  );
}

export function PayrollCalculator({
  month,
  months,
  rates,
}: {
  month: string;
  months: Array<{ value: string; label: string }>;
  rates: StatutoryConfigBundle;
}) {
  const router = useRouter();
  const id = useId();
  const [mode, setMode] = useState<Mode>("gross");
  const [fields, setFields] = useState(EMPTY_FIELDS);
  const [flags, setFlags] = useState(EMPTY_FLAGS);
  const [changingMonth, startMonthChange] = useTransition();

  const monthLabel = months.find((option) => option.value === month)?.label ?? month;
  const missing = missingCalculatorRates(rates);
  const canCalculate = missing.length === 0;

  const setField = (field: AmountField) => (value: string) =>
    setFields((current) => ({ ...current, [field]: value }));

  const calculationInputs = useMemo(
    () => ({ mode, fields, flags }),
    [mode, fields, flags],
  );
  const deferred = useDeferredValue(calculationInputs);

  const outcome = useMemo(() => {
    if (!canCalculate) return null;
    const read = (field: AmountField) => parseField(field, deferred.fields[field]);
    const target = read("targetNet");
    const basic = read("basicSalary");
    const main = deferred.mode === "net" ? target : basic;
    const shared = {
      taxableAllowances: read("taxableAllowances"),
      nonTaxableAllowances: read("nonTaxableAllowances"),
      otherDeductions: read("otherDeductions"),
      pensionAnnual: read("pensionAnnual"),
      otherApprovedAnnual: read("otherApprovedAnnual"),
      // Only on screen in Employer cost, so they only count there.
      employerBenefits: deferred.mode === "employer" ? read("employerBenefits") : 0,
      gratuityPercent: deferred.mode === "employer" ? read("gratuityPercent") : 0,
    };
    const age = read("age");
    if (main == null || age == null || Object.values(shared).some((value) => value == null)) {
      return { kind: "invalid" as const };
    }
    if (main === 0) return { kind: "empty" as const };
    const input: Omit<CalculatorInput, "basicSalary"> = {
      ...(shared as Record<keyof typeof shared, number>),
      ...deferred.flags,
      age: deferred.fields.age.trim() === "" ? null : age,
    };
    if (deferred.mode !== "net") {
      return {
        kind: "result" as const,
        result: calculatePay({ ...input, basicSalary: main }, rates, month),
        solved: null,
        target: null,
      };
    }
    const solved = solveNetToGross(input, main, rates, month);
    return solved
      ? { kind: "result" as const, result: solved.result, solved, target: main }
      : { kind: "unreachable" as const };
  }, [canCalculate, deferred, rates, month]);

  const result = outcome?.kind === "result" ? outcome.result : null;
  const year = month.slice(0, 4);
  const schedules = [
    { name: "PAYE", href: "/payroll/settings/paye", record: rates.paye },
    { name: "NIS", href: "/payroll/settings/nis", record: rates.nisClasses[0] ?? null },
    { name: "Health Surcharge", href: "/payroll/settings/health", record: rates.health },
  ];
  const ratesLabel = schedules
    .map(({ name, record }) => `${name} from ${formatDisplayDate(record?.effectiveFrom)}`)
    .join(", ");

  function amountInput(field: AmountField, label: string, hint?: ReactNode) {
    const invalid = parseField(field, fields[field]) == null;
    const fieldId = `${id}-${field}`;
    return (
      <div>
        <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
        <Input
          id={fieldId}
          className="mt-1.5 tabular-nums"
          inputMode={field === "age" ? "numeric" : "decimal"}
          autoComplete="off"
          placeholder={field === "age" ? "Not entered" : "0.00"}
          value={fields[field]}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid || hint ? `${fieldId}-note` : undefined}
          onChange={(event) => setField(field)(event.target.value)}
        />
        {invalid ? (
          <FieldError id={`${fieldId}-note`}>
            {field === "age"
              ? "Enter a whole number of years."
              : field === "gratuityPercent"
                ? "Enter a percentage from 0 to 100."
                : "Enter an amount from 0 to 10,000,000, with up to 2 decimals."}
          </FieldError>
        ) : hint ? (
          <FieldHint id={`${fieldId}-note`}>{hint}</FieldHint>
        ) : null}
      </div>
    );
  }

  function checkbox(flag: keyof typeof EMPTY_FLAGS, label: string, hint?: string) {
    return (
      <label className="flex items-start gap-2.5 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={flags[flag]}
          onChange={(event) =>
            setFlags((current) => ({ ...current, [flag]: event.target.checked }))
          }
        />
        <span>
          <span className="font-medium text-heading">{label}</span>
          {hint ? <span className="block text-muted-foreground">{hint}</span> : null}
        </span>
      </label>
    );
  }

  async function copySummary() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(
        summaryText(result, monthLabel, ratesLabel, flags.td1OnFile),
      );
      toast.success("Summary copied.");
    } catch {
      toast.error("Could not copy. Your browser blocked it.");
    }
  }

  return (
    <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section aria-label="Calculation inputs" className="space-y-6">
        <div
          role="group"
          aria-label="Calculation type"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border p-1"
        >
          {MODES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={mode === option.value}
              onClick={() => setMode(option.value)}
              className={cn(
                "min-h-9 rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                UI_MOTION.control,
                mode === option.value ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor={`${id}-month`}>Pay month</FieldLabel>
            <select
              id={`${id}-month`}
              className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={month}
              onChange={(event) => {
                const next = event.target.value;
                startMonthChange(() =>
                  router.replace(`/payroll/calculator?month=${next}`, { scroll: false }),
                );
              }}
            >
              {months.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          {mode === "net"
            ? amountInput("targetNet", "Take-home pay wanted (monthly)")
            : amountInput("basicSalary", "Basic salary (monthly)")}
          {amountInput("taxableAllowances", "Taxable allowances (monthly)")}
          {amountInput(
            "nonTaxableAllowances",
            "Non-taxable allowances (monthly)",
            "Only amounts BIR has approved as non-taxable.",
          )}
          {mode === "employer" ? (
            <>
              {amountInput(
                "employerBenefits",
                "Employer-paid benefits (monthly)",
                "Pension, insurance and medical paid by the employer.",
              )}
              {amountInput(
                "gratuityPercent",
                "Gratuity (% of basic salary)",
                "Set aside now, paid at contract end.",
              )}
            </>
          ) : null}
        </div>

        {checkbox(
          "td1OnFile",
          `TD1 on file for ${year}`,
          flags.td1OnFile
            ? "Personal allowance and NIS relief are applied."
            : "No TD1 means no personal allowance or NIS relief, so PAYE is higher.",
        )}

        <div>
          <Disclosure title="More options">
            <div className="space-y-5 pt-1">
              <div className="grid gap-5 sm:grid-cols-2">
                {amountInput("otherDeductions", "Other deductions from pay (monthly)")}
                {amountInput(
                  "age",
                  "Age",
                  "Changes NIS and Health Surcharge for young and older employees.",
                )}
                {amountInput(
                  "pensionAnnual",
                  "Pension on the TD1 (annual)",
                  "Lowers taxable income. Not taken from pay here.",
                )}
                {amountInput(
                  "otherApprovedAnnual",
                  "Other BIR-approved deductions (annual)",
                  "For example tertiary education. Enter only approved amounts.",
                )}
              </div>
              {checkbox(
                "nonTaxableCountsForNis",
                "Non-taxable allowances count for NIS and Health Surcharge",
                "Match how the allowance is set up in payroll.",
              )}
              {checkbox(
                "receivingNisRetirementBenefit",
                "Receiving an NIS retirement benefit",
                `Matters from age ${rates.nisEligibility.earlyRetirementAge}. Enter the age as well.`,
              )}
            </div>
          </Disclosure>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setFields(EMPTY_FIELDS);
            setFlags(EMPTY_FLAGS);
          }}
        >
          <RotateCcw />
          Reset
        </Button>
      </section>

      <section
        aria-label="Calculation results"
        aria-busy={changingMonth}
        className={cn(
          "min-w-0 space-y-5 lg:sticky lg:top-20",
          changingMonth && "opacity-60",
        )}
      >
        {!canCalculate ? (
          <PageAlert severity="error" title={`No ${missing.join(", ")} rates for ${monthLabel}`}>
            Choose another month, or add the rates under Statutory rates.
          </PageAlert>
        ) : outcome?.kind === "empty" ? (
          <p className="py-10 text-sm text-muted-foreground">
            {mode === "net"
              ? "Enter the take-home pay wanted to see the salary needed."
              : "Enter a basic salary to see the result."}
          </p>
        ) : outcome?.kind === "invalid" ? (
          <p className="py-10 text-sm text-muted-foreground">
            Correct the marked fields to see the result.
          </p>
        ) : outcome?.kind === "unreachable" ? (
          <PageAlert severity="warning" title="No salary found">
            No basic salary up to 10,000,000 a month gives that take-home pay.
          </PageAlert>
        ) : result && outcome?.kind === "result" ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div aria-live="polite">
                <p className={UI_TYPOGRAPHY.metaLabel}>
                  {deferred.mode === "net"
                    ? "Basic salary needed"
                    : deferred.mode === "employer"
                      ? "Total employer cost this month"
                      : "Net pay"}
                  {` · ${monthLabel}`}
                </p>
                <p className={cn("mt-1", UI_TYPOGRAPHY.moneyHero)}>
                  {formatMoney(
                    deferred.mode === "net"
                      ? result.basicSalary
                      : deferred.mode === "employer"
                        ? result.employerMonth.total
                        : result.netPay,
                  )}
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={copySummary}>
                <Copy />
                Copy summary
              </Button>
            </div>

            {outcome.solved && outcome.solved.difference !== 0 ? (
              <PageAlert severity="warning" title="Allowances already pass the target">
                {`Even with no basic salary, net pay is ${formatMoney(outcome.solved.difference)} above ${formatMoney(outcome.target)}.`}
              </PageAlert>
            ) : null}
            {outcome.solved && outcome.solved.otherSalaries.length > 0 ? (
              <PageAlert severity="information" title="More than one salary gives this net pay">
                {`This is the lowest. ${outcome.solved.otherSalaries.map((salary) => formatMoney(salary)).join(" and ")} also gives it, because the employee moves to a higher NIS class.`}
              </PageAlert>
            ) : null}
            {result.warnings.map((warning) => (
              <PageAlert key={warning} severity="warning" title="Check this">
                {warning}
              </PageAlert>
            ))}

            {deferred.mode === "employer" ? (
              <EmployerCostTable month={result.employerMonth} year={result.employerYear} />
            ) : null}

            <div>
              {deferred.mode === "employer" ? (
                <SectionHeading className="mb-1">Employee&apos;s pay</SectionHeading>
              ) : null}
              <dl>
                {result.payslip.earnings
                  .filter((line) => line.amount > 0)
                  .map((line) => (
                    <Row key={line.label} label={line.label} value={formatMoney(line.amount)} />
                  ))}
                <Row label="Gross pay" value={formatMoney(result.grossPay)} strong />
                <Row label="PAYE" value={`−${formatMoney(result.paye)}`} />
                <Row label="NIS (employee)" value={`−${formatMoney(result.nisEmployee)}`} />
                <Row label="Health Surcharge" value={`−${formatMoney(result.healthSurcharge)}`} />
                {result.otherDeductions > 0 ? (
                  <Row label="Other deductions" value={`−${formatMoney(result.otherDeductions)}`} />
                ) : null}
                <Row
                  label="Net pay"
                  hint={`${percent(result.takeHomeShare)} of gross pay`}
                  value={formatMoney(result.netPay)}
                  strong
                />
                {deferred.mode !== "employer" ? (
                  <Row
                    label="Employer cost"
                    hint={`Includes ${formatMoney(result.employerMonth.employerNis)} employer NIS`}
                    value={formatMoney(
                      result.employerMonth.gross + result.employerMonth.employerNis,
                    )}
                  />
                ) : null}
              </dl>
            </div>

            <div className="border-b border-border/70">
              <Disclosure title="How PAYE is worked out">
                <PayeWorking result={result} />
              </Disclosure>
              <Disclosure title="How NIS and Health Surcharge are worked out">
                <NisWorking result={result} />
              </Disclosure>
              <Disclosure title="Rates and assumptions">
                <ul className="space-y-1.5 text-sm">
                  {schedules.map(({ name, href, record }) => (
                    <li key={name}>
                      <Link
                        href={href}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {name}
                      </Link>
                      {` rates in effect from ${formatDisplayDate(record?.effectiveFrom)}`}
                      {record?.versionLabel ? ` (${record.versionLabel})` : ""}
                    </li>
                  ))}
                  {rates.paye && String(rates.paye.taxYear) !== year ? (
                    <li className="text-warning-ink">
                      {`The PAYE rates are the ${rates.paye.taxYear} ones. None are recorded for ${year}.`}
                    </li>
                  ) : null}
                  <li>A full year on the same monthly pay, with no other employer.</li>
                  <li>The employee qualifies for the personal allowance when a TD1 is on file.</li>
                  <li>Not covered: mid-year starts, part months, bonuses and back pay.</li>
                  {deferred.mode === "employer" ? (
                    <li>{`Full-year employer NIS uses ${result.weeksInYear} weeks at this month's rate.`}</li>
                  ) : null}
                </ul>
              </Disclosure>
            </div>
          </>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {SIMULATION_LABEL}. Nothing is saved and no payslip changes.
        </p>
      </section>
    </div>
  );
}
