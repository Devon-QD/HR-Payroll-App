"use client";

import type { PartMonthMethod } from "@/src/modules/payroll/lib/pay-rules";
import { useDeferredValue, useId, useMemo, useState, type ReactNode } from "react";
import { Copy, CopyPlus, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import {
  Disclosure,
  Row,
  SIMULATION_LABEL,
} from "@/src/modules/payroll/components/payroll-calculator-parts";
import { parseCalculatorAmount } from "@/src/modules/payroll/lib/payroll-calculator";
import {
  calculateYear,
  yearProblems,
  type YearFigureSource,
  type YearInput,
  type YearPeriod,
  type YearPeriodType,
  type YearRates,
  type YearResult,
  type YearRow,
} from "@/src/modules/payroll/lib/payroll-year-calculator";

const PERIOD_AMOUNTS = [
  "basicSalary",
  "taxableAllowances",
  "nonTaxableAllowances",
  "oneOffTaxable",
  "actualPaye",
  "actualNis",
  "actualHealth",
] as const;
type PeriodAmount = (typeof PERIOD_AMOUNTS)[number];

/** A period as typed. Dates are MM-DD so the year can change without re-entry. */
type PeriodForm = Omit<YearPeriod, PeriodAmount | "oneOffMonth"> &
  Record<PeriodAmount, string> & { oneOffMonth: string };

const YEAR_AMOUNTS = [
  "pensionAnnual",
  "otherApprovedAnnual",
  "personalAllowance",
  "taxCredits",
  "age",
] as const;
type YearAmount = (typeof YEAR_AMOUNTS)[number];

type Scenario = "PREVIOUS_JOB" | "NO_PREVIOUS_JOB" | "PAY_CHANGE" | "FIXED_TERM" | "CUSTOM";

export type YearForm = {
  scenario: Scenario;
  periods: PeriodForm[];
  amounts: Record<YearAmount, string>;
  td1OnFile: boolean;
  nonTaxableCountsForNis: boolean;
  receivingNisRetirementBenefit: boolean;
};

const SCENARIOS: Array<{
  value: Scenario;
  label: string;
  periods: Array<[YearPeriodType, string, string]>;
}> = [
  {
    value: "PREVIOUS_JOB",
    label: "Joined from another job",
    periods: [
      ["OTHER", "01-01", "06-30"],
      ["EXPECTED", "07-01", "12-31"],
    ],
  },
  {
    value: "NO_PREVIOUS_JOB",
    label: "Joined, no earlier pay",
    periods: [["EXPECTED", "07-01", "12-31"]],
  },
  {
    value: "PAY_CHANGE",
    label: "Pay changed mid-year",
    periods: [
      ["PAID", "01-01", "06-30"],
      ["EXPECTED", "07-01", "12-31"],
    ],
  },
  {
    value: "FIXED_TERM",
    label: "Fixed-term contract",
    periods: [["EXPECTED", "01-01", "06-30"]],
  },
  { value: "CUSTOM", label: "My own timeline", periods: [] },
];

const TYPE_LABELS: Record<YearPeriodType, string> = {
  OTHER: "Another employer",
  PAID: "This employer, already paid",
  EXPECTED: "This employer, still to be paid",
};

const SOURCE_LABELS: Record<YearFigureSource, string> = {
  CONFIRMED: "On a TD4 or payslip",
  DECLARED: "Told by the employee",
  ESTIMATED: "Estimated",
};

const SELECT_CLASS = "mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const AMOUNT_ERROR = "Enter an amount from 0 to 10,000,000, with up to 2 decimals.";
const ADVISORY =
  "An estimate, not an instruction from BIR. Confirm with BIR before deducting this from anyone's pay.";

const MONTHS = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, "0"),
  label: new Date(Date.UTC(2027, index, 1)).toLocaleDateString("en-TT", {
    month: "long",
    timeZone: "UTC",
  }),
}));

let lastPeriodId = 0;
function newPeriod(type: YearPeriodType, start: string, end: string): PeriodForm {
  lastPeriodId += 1;
  return {
    id: `period-${lastPeriodId}`,
    type,
    employer: "",
    start,
    end,
    entry: "MONTHLY",
    basicSalary: "",
    taxableAllowances: "",
    nonTaxableAllowances: "",
    oneOffTaxable: "",
    oneOffMonth: "",
    actualPaye: "",
    actualNis: "",
    actualHealth: "",
    estimatePaye: false,
    source: "CONFIRMED",
  };
}

export function newYearForm(): YearForm {
  return {
    scenario: "PREVIOUS_JOB",
    periods: SCENARIOS[0]!.periods.map((period) => newPeriod(...period)),
    amounts: {
      pensionAnnual: "",
      otherApprovedAnnual: "",
      personalAllowance: "",
      taxCredits: "",
      age: "",
    },
    td1OnFile: true,
    nonTaxableCountsForNis: false,
    receivingNisRetirementBenefit: false,
  };
}

/** Lay out a scenario's dates, keeping amounts already typed for each kind of period. */
function applyScenario(form: YearForm, scenario: Scenario): YearForm {
  const layout = SCENARIOS.find((option) => option.value === scenario)!.periods;
  if (layout.length === 0) return { ...form, scenario };
  const spare = [...form.periods];
  return {
    ...form,
    scenario,
    periods: layout.map(([type, start, end]) => {
      const index = spare.findIndex((period) => period.type === type);
      const kept = index >= 0 ? spare.splice(index, 1)[0]! : null;
      return kept ? { ...kept, start, end } : newPeriod(type, start, end);
    }),
  };
}

function parseAge(value: string): number | null {
  const age = parseCalculatorAmount(value, 120);
  return age != null && Number.isInteger(age) ? age : null;
}

/** 29 February only exists in a leap year; otherwise use the 28th. */
function dateIn(year: number, monthDay: string): string {
  if (monthDay !== "02-29") return monthDay ? `${year}-${monthDay}` : "";
  return new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1 ? `${year}-02-29` : `${year}-02-28`;
}

/** Null when something typed cannot be read. */
function readForm(form: YearForm, year: number): YearInput | null {
  const blankIsNull = (value: string) =>
    value.trim() === "" ? null : parseCalculatorAmount(value);
  const typed = [
    ...form.periods.flatMap((period) => PERIOD_AMOUNTS.map((field) => period[field])),
    ...YEAR_AMOUNTS.filter((field) => field !== "age").map((field) => form.amounts[field]),
  ];
  if (typed.some((value) => parseCalculatorAmount(value) == null)) return null;
  if (parseAge(form.amounts.age) == null) return null;
  const amount = (value: string) => parseCalculatorAmount(value) ?? 0;
  return {
    year,
    td1OnFile: form.td1OnFile,
    pensionAnnual: amount(form.amounts.pensionAnnual),
    otherApprovedAnnual: amount(form.amounts.otherApprovedAnnual),
    personalAllowance: blankIsNull(form.amounts.personalAllowance),
    taxCredits: amount(form.amounts.taxCredits),
    nonTaxableCountsForNis: form.nonTaxableCountsForNis,
    receivingNisRetirementBenefit: form.receivingNisRetirementBenefit,
    age: form.amounts.age.trim() === "" ? null : parseAge(form.amounts.age),
    periods: form.periods.map((period) => ({
      ...period,
      start: dateIn(year, period.start),
      end: dateIn(year, period.end),
      basicSalary: amount(period.basicSalary),
      taxableAllowances: amount(period.taxableAllowances),
      nonTaxableAllowances: amount(period.nonTaxableAllowances),
      oneOffTaxable: amount(period.oneOffTaxable),
      oneOffMonth: period.oneOffMonth ? `${year}-${period.oneOffMonth}` : null,
      actualPaye: blankIsNull(period.actualPaye),
      actualNis: blankIsNull(period.actualNis),
      actualHealth: blankIsNull(period.actualHealth),
    })),
  };
}

function rowStatus(row: YearRow): string {
  if (row.kind === "NO_PAY") return "No pay entered";
  if (row.kind === "EXPECTED") return "Expected";
  const employer = row.kind === "OTHER" ? row.employer || "Another employer" : "This employer";
  return `${employer} · ${
    row.source === "CONFIRMED" ? "Confirmed" : row.source === "DECLARED" ? "Told by employee" : "Estimated"
  }`;
}

function rowDates(row: YearRow): string {
  const month = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString("en-TT", { month: "short", timeZone: "UTC" });
  const end = new Date(`${row.end}T00:00:00Z`);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  if (!row.start.endsWith("-01") || end.getUTCDate() !== lastDay) {
    return `${Number(row.start.slice(8))} ${month(row.start)} to ${end.getUTCDate()} ${month(row.end)}`;
  }
  return row.start.slice(0, 7) === row.end.slice(0, 7)
    ? month(row.start)
    : `${month(row.start)} to ${month(row.end)}`;
}

const money = (value: number | null) => (value == null ? "Not known" : formatMoney(value));

function AnnualBreakdown({ result, year }: { result: YearResult; year: number }) {
  const [wide, setWide] = useState(false);
  type Column = {
    label: string;
    /** Only with every column shown. */
    extra?: boolean;
    text?: (row: YearRow) => string;
    value?: (row: YearRow) => number | null;
    estimated?: (row: YearRow) => boolean;
    noTotal?: boolean;
  };
  const columns: Column[] = [
    { label: "Basic salary", extra: true, value: (row) => row.basicSalary },
    {
      label: "Taxable allowances",
      extra: true,
      value: (row) => row.taxableAllowances,
    },
    { label: "Bonus and one-off", extra: true, value: (row) => row.oneOffTaxable },
    { label: "Non-taxable", extra: true, value: (row) => row.nonTaxableAllowances },
    { label: "Gross", value: (row) => row.gross },
    { label: "Taxable", value: (row) => row.taxable },
    { label: "NIS class", extra: true, text: (row) => row.nisClass ?? "None" },
    { label: "NIS", value: (row) => row.nisEmployee, estimated: (row) => row.nisEstimated },
    { label: "Employer NIS", extra: true, value: (row) => row.nisEmployer, estimated: (row) => row.nisEstimated },
    { label: "Health Surcharge", value: (row) => row.health, estimated: (row) => row.healthEstimated },
    { label: "Standard PAYE", value: (row) => row.paye, estimated: (row) => row.payeEstimated },
    { label: "Reconciled PAYE", value: (row) => row.reconciledPaye, estimated: (row) => row.payeEstimated },
    { label: "Net pay", value: (row) => row.net },
    { label: "Taxable to date", extra: true, noTotal: true, value: (row) => row.cumulativeTaxable },
    { label: "PAYE to date", extra: true, noTotal: true, value: (row) => row.cumulativePaye },
  ];
  const shown = columns.filter((column) => wide || !column.extra);
  const total = (column: Column) => {
    if (!column.value || column.noTotal) return "";
    const values = result.rows.map(column.value);
    return values.some((value) => value == null)
      ? "Not known"
      : formatMoney(values.reduce<number>((sum, value) => sum + (value ?? 0), 0));
  };
  const hasEstimates = result.rows.some(
    (row) => row.gross > 0 && (row.nisEstimated || row.healthEstimated || row.payeEstimated),
  );

  return (
    <section aria-label="Annual breakdown">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <SectionHeading>{`${year} breakdown`}</SectionHeading>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={wide}
            onChange={(event) => setWide(event.target.checked)}
          />
          Show all columns
        </label>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Breakdown table, scrolls sideways">
        <table className="phone-cards w-full whitespace-nowrap text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="py-2 pr-4 text-left align-bottom font-medium">Period</th>
              <th scope="col" className="py-2 pr-4 text-left align-bottom font-medium">Status</th>
              {shown.map((column) => (
                <th key={column.label} scope="col" className="whitespace-normal py-2 pl-3 text-right align-bottom font-medium">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr
                key={row.key}
                className={cn(
                  "border-b border-border/60",
                  row.kind !== "EXPECTED" && row.kind !== "NO_PAY" && "bg-muted/40",
                  row.kind === "NO_PAY" && "text-muted-foreground",
                )}
              >
                <th scope="row" className="py-2 pr-4 text-left font-medium">{rowDates(row)}</th>
                <td data-label="Status" className="py-2 pr-4 text-muted-foreground">{rowStatus(row)}</td>
                {shown.map((column) => {
                  const value = column.value?.(row);
                  return (
                    <td key={column.label} data-label={column.label} className="py-2 pl-3 text-right tabular-nums">
                      {row.kind === "NO_PAY"
                        ? ""
                        : column.text
                          ? column.text(row)
                          : `${money(value ?? null)}${value && column.estimated?.(row) ? "*" : ""}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold text-heading">
              <th scope="row" className="py-2 pr-4 text-left">Year</th>
              <td />
              {shown.map((column) => (
                <td key={column.label} data-label={column.label} className="py-2 pl-3 text-right tabular-nums">
                  {total(column)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {hasEstimates ? "* Worked out from the pay entered, not an actual amount. " : ""}
        Pay already received is shown as one line per period. Net pay uses the reconciled PAYE.
      </p>
    </section>
  );
}

function summaryText(result: YearResult, year: number, td1OnFile: boolean): string {
  return [
    SIMULATION_LABEL,
    `Income year ${year}`,
    ...result.rows
      .filter((row) => row.kind === "OTHER" || row.kind === "PAID")
      .map(
        (row) =>
          `${rowDates(row)}, ${rowStatus(row)}: taxable ${formatMoney(row.taxable)}, PAYE ${money(row.paye)}${row.payeEstimated ? " (estimated)" : ""}, NIS ${formatMoney(row.nisEmployee)}${row.nisEstimated ? " (estimated)" : ""}`,
      ),
    `Expected from this employer: ${formatMoney(result.expectedTaxable)} taxable over ${result.remainingMonths} months`,
    `Taxable pay for the year: ${formatMoney(result.annualTaxable)}`,
    `Personal allowance: ${formatMoney(result.personalAllowance)}`,
    `Allowable NIS: ${formatMoney(result.allowableNis)}`,
    `Other deductions: ${formatMoney(result.otherDeductions)}`,
    `Chargeable income: ${formatMoney(result.chargeableIncome)}`,
    `Tax for the year: ${formatMoney(result.annualTax)}`,
    `PAYE already deducted: ${money(result.payeDeducted)}`,
    `Tax still to collect: ${money(result.remainingTax)}`,
    ...(result.overpaid ? [`PAYE deducted above the year's tax: ${formatMoney(result.overpaid)}`] : []),
    ...(result.remainingMonths > 0
      ? [
          `Standard PAYE: ${money(result.standardPaye)} a month`,
          `Reconciled PAYE: ${money(result.reconciledPaye)} a month`,
        ]
      : []),
    `TD1 on file: ${td1OnFile ? "Yes" : "No"}`,
    ...result.warnings,
    ADVISORY,
  ].join("\n");
}

function Results({ result, year }: { result: YearResult; year: number }) {
  const months = `${result.remainingMonths} month${result.remainingMonths === 1 ? "" : "s"}`;
  return (
    <>
      <div aria-live="polite">
        <p className={UI_TYPOGRAPHY.metaLabel}>{`Estimated income tax · ${year}`}</p>
        <p className={cn("mt-1", UI_TYPOGRAPHY.moneyHero)}>{formatMoney(result.annualTax)}</p>
      </div>

      <dl>
        <Row
          label="PAYE already deducted"
          hint={result.payeEstimated ? "Includes an estimate" : undefined}
          value={money(result.payeDeducted)}
        />
        <Row label="Tax still to collect" value={money(result.remainingTax)} strong />
      </dl>

      {result.payeDeducted == null ? (
        <PageAlert severity="warning" title="Earlier PAYE is not known">
          Enter the PAYE deducted, or choose to estimate it, to see the tax still to collect. Enter 0 only if no PAYE was deducted.
        </PageAlert>
      ) : null}
      {result.payeEstimated ? (
        <PageAlert severity="warning" title="Based on estimated PAYE">
          The earlier PAYE was worked out from the pay entered. The actual amount may differ. Replace it when you have the TD4 or final payslip.
        </PageAlert>
      ) : null}
      {result.overpaid ? (
        <PageAlert severity="information" title={`${formatMoney(result.overpaid)} more PAYE than the year's tax`}>
          This does not mean the employer should refund it. The employee can raise it with BIR.
        </PageAlert>
      ) : null}
      {result.remainingMonths === 0 && result.remainingTax ? (
        <PageAlert severity="warning" title="No pay left to deduct from">
          {`${formatMoney(result.remainingTax)} of the year's tax would still be owed.`}
        </PageAlert>
      ) : null}
      {result.warnings.map((warning) => (
        <PageAlert key={warning} severity="warning" title="Check this">
          {warning}
        </PageAlert>
      ))}

      {result.remainingMonths > 0 ? (
        <div>
          <SectionHeading className="mb-2">PAYE for each month still to be paid</SectionHeading>
          <dl className="grid gap-x-8 sm:grid-cols-2">
            <div className="border-t border-border py-3">
              <dt className="text-sm font-medium text-heading">Standard PAYE</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-heading">
                {money(result.standardPaye)}
              </dd>
              <dd className="mt-1 text-xs text-muted-foreground">
                The first month&apos;s pay, taxed as if earned all year.
              </dd>
            </div>
            <div className="border-t border-border py-3">
              <dt className="text-sm font-medium text-heading">Reconciled PAYE (estimate)</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-heading">
                {money(result.reconciledPaye)}
              </dd>
              <dd className="mt-1 text-xs text-muted-foreground">
                {`Tax still to collect, spread over ${months}.`}
                {result.reconciledLastPaye != null &&
                result.reconciledLastPaye !== result.reconciledPaye
                  ? ` The last month is ${formatMoney(result.reconciledLastPaye)}, so it adds up exactly.`
                  : ""}
              </dd>
            </div>
          </dl>
          <p className="text-sm">{ADVISORY}</p>
          {result.standardDifference != null && Math.abs(result.standardDifference) >= 1 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {`With standard PAYE every month, the year would end ${formatMoney(Math.abs(result.standardDifference))} ${result.standardDifference > 0 ? "over" : "under"} the estimated tax.`}
            </p>
          ) : null}
          {result.payrollWithoutRecord != null ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {`Payroll in this app would deduct ${formatMoney(result.payrollWithoutRecord)} in the first month for someone hired this year, until their previous-employer record is verified.`}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="border-b border-border/70">
        <Disclosure title="How the year's tax is worked out">
          <dl>
            <Row label="Other employers" value={formatMoney(result.otherEmployerTaxable)} />
            <Row label="This employer, already paid" value={formatMoney(result.paidTaxable)} />
            <Row label="This employer, still to be paid" value={formatMoney(result.expectedTaxable)} />
            <Row label="Taxable pay for the year" value={formatMoney(result.annualTaxable)} strong />
            <Row label="Less personal allowance" value={formatMoney(result.personalAllowance)} />
            <Row
              label="Less allowable NIS"
              hint={`From ${formatMoney(result.annualNis)} employee NIS${result.nisEstimated ? ", partly worked out from pay" : ""}`}
              value={formatMoney(result.allowableNis)}
            />
            {result.otherDeductions > 0 ? (
              <Row label="Less pension and approved deductions" value={formatMoney(result.otherDeductions)} />
            ) : null}
            <Row label="Chargeable income" value={formatMoney(result.chargeableIncome)} strong />
            {result.taxCredits > 0 ? (
              <Row label="Less tax credits" value={formatMoney(result.taxCredits)} />
            ) : null}
            <Row label="Tax for the year" value={formatMoney(result.annualTax)} strong />
          </dl>
        </Disclosure>
        <Disclosure title="Assumptions">
          <ul className="space-y-1.5 text-sm">
            <li>The personal allowance is given once for the year. It is not reduced for a part year.</li>
            <li>NIS uses the class and rates for each month, and the Mondays worked.</li>
            <li>Part months are paid by calendar days, as payroll does.</li>
            <li>A month with a bonus shows high standard PAYE, because payroll taxes it as if paid every month.</li>
            <li>Amounts are monthly. Convert weekly or fortnightly pay, or enter period totals.</li>
          </ul>
        </Disclosure>
      </div>
    </>
  );
}

export function PayrollYearCalculator({
  modeToggle,
  year,
  years,
  onYearChange,
  changingYear,
  rates,
  form,
  onFormChange,
  partMonth,
}: {
  partMonth?: PartMonthMethod;
  modeToggle: ReactNode;
  year: number;
  years: number[];
  onYearChange: (year: number) => void;
  changingYear: boolean;
  rates: YearRates;
  form: YearForm;
  onFormChange: (update: (current: YearForm) => YearForm) => void;
}) {
  const id = useId();
  const deferred = useDeferredValue(form);
  const outcome = useMemo(() => {
    const read = readForm(deferred, year);
    if (!read) return { kind: "invalid" as const };
    const input = { ...read, partMonth };
    const problems = yearProblems(input, rates);
    const general = problems.find((problem) => problem.periodId == null);
    if (general) return { kind: "noRates" as const, message: general.message };
    if (problems.length > 0) return { kind: "invalid" as const };
    const paid = (period: YearPeriod) =>
      period.basicSalary + period.taxableAllowances + period.nonTaxableAllowances + period.oneOffTaxable;
    if (input.periods.length === 0 || input.periods.every((period) => paid(period) === 0))
      return { kind: "empty" as const };
    const blank = input.periods.some((period) => paid(period) === 0);
    return { kind: "result" as const, result: calculateYear(input, rates), blank };
  }, [deferred, year, rates]);
  const result = outcome.kind === "result" ? outcome.result : null;

  const update = (change: Partial<YearForm>) =>
    onFormChange((current) => ({ ...current, ...change }));
  const updatePeriod = (periodId: string, change: Partial<PeriodForm>) =>
    onFormChange((current) => ({
      ...current,
      periods: current.periods.map((period) =>
        period.id === periodId ? { ...period, ...change } : period,
      ),
    }));

  function field(
    key: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { hint?: string; placeholder?: string; age?: boolean } = {},
  ) {
    const invalid =
      (options.age ? parseAge(value) : parseCalculatorAmount(value)) == null;
    const fieldId = `${id}-${key}`;
    return (
      <div>
        <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
        <Input
          id={fieldId}
          className="mt-1.5 tabular-nums"
          inputMode={options.age ? "numeric" : "decimal"}
          autoComplete="off"
          placeholder={options.placeholder ?? "0.00"}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid || options.hint ? `${fieldId}-note` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        {invalid ? (
          <FieldError id={`${fieldId}-note`}>
            {options.age ? "Enter a whole number of years." : AMOUNT_ERROR}
          </FieldError>
        ) : options.hint ? (
          <FieldHint id={`${fieldId}-note`}>{options.hint}</FieldHint>
        ) : null}
      </div>
    );
  }

  function check(label: string, checked: boolean, onChange: (checked: boolean) => void, hint?: string) {
    return (
      <label className="flex items-start gap-2.5 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>
          <span className="font-medium text-heading">{label}</span>
          {hint ? <span className="block text-muted-foreground">{hint}</span> : null}
        </span>
      </label>
    );
  }

  function select<T extends string>(
    key: string,
    label: string,
    value: T,
    options: Array<{ value: T; label: string }>,
    onChange: (value: T) => void,
  ) {
    return (
      <div>
        <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
        <select
          id={`${id}-${key}`}
          className={SELECT_CLASS}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  function periodEditor(period: PeriodForm, index: number) {
    const past = period.type !== "EXPECTED";
    const total = past && period.entry === "TOTAL";
    const suffix = total ? "(total)" : "(monthly)";
    const key = (name: string) => `${period.id}-${name}`;
    const set = (change: Partial<PeriodForm>) => updatePeriod(period.id, change);
    const amount = (
      name: PeriodAmount,
      label: string,
      options?: { hint?: string; placeholder?: string },
    ) => field(key(name), label, period[name], (value) => set({ [name]: value }), options);
    const reversed = period.start !== "" && period.end !== "" && period.end < period.start;
    const date = (name: "start" | "end", label: string) => (
      <div>
        <FieldLabel htmlFor={`${id}-${key(name)}`}>{label}</FieldLabel>
        <Input
          id={`${id}-${key(name)}`}
          type="date"
          className="mt-1.5"
          min={`${year}-01-01`}
          max={`${year}-12-31`}
          value={dateIn(year, period[name])}
          aria-invalid={reversed || period[name] === "" || undefined}
          onChange={(event) => set({ [name]: event.target.value.slice(5) })}
        />
      </div>
    );

    return (
      <fieldset key={period.id} className="space-y-4 border-t border-border pt-4">
        <legend className="sr-only">{`Period ${index + 1}`}</legend>
        <div className="flex items-center justify-between gap-3">
          <p aria-hidden className="text-sm font-semibold text-heading">{`Period ${index + 1}`}</p>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Duplicate period ${index + 1}`}
              onClick={() =>
                onFormChange((current) => {
                  const copy = {
                    ...period,
                    id: newPeriod(period.type, period.start, period.end).id,
                  };
                  return {
                    ...current,
                    periods: current.periods.flatMap((item) =>
                      item.id === period.id ? [item, copy] : [item],
                    ),
                  };
                })
              }
            >
              <CopyPlus />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove period ${index + 1}`}
              onClick={() =>
                onFormChange((current) => ({
                  ...current,
                  periods: current.periods.filter((item) => item.id !== period.id),
                }))
              }
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={period.type === "OTHER" ? undefined : "sm:col-span-2"}>
            {select(
              key("type"),
              "Paid by",
              period.type,
              (Object.keys(TYPE_LABELS) as YearPeriodType[]).map((value) => ({
                value,
                label: TYPE_LABELS[value],
              })),
              (type) => set({ type }),
            )}
          </div>
          {period.type === "OTHER" ? (
            <div>
              <FieldLabel htmlFor={`${id}-${key("employer")}`}>Employer name (optional)</FieldLabel>
              <Input
                id={`${id}-${key("employer")}`}
                className="mt-1.5"
                autoComplete="off"
                maxLength={80}
                value={period.employer}
                onChange={(event) => set({ employer: event.target.value })}
              />
            </div>
          ) : null}
          {date("start", "From")}
          {date("end", "To")}
        </div>
        {reversed ? <FieldError>The end date is before the start date.</FieldError> : null}
        {past ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {select(
              key("entry"),
              "Amounts are",
              period.entry,
              [
                { value: "MONTHLY", label: "Per month" },
                { value: "TOTAL", label: "Totals for the period" },
              ],
              (entry) => set({ entry }),
            )}
            {select(
              key("source"),
              "Figures are",
              period.source,
              (Object.keys(SOURCE_LABELS) as YearFigureSource[]).map((value) => ({
                value,
                label: SOURCE_LABELS[value],
              })),
              (source) => set({ source }),
            )}
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          {amount("basicSalary", total ? "Taxable pay (total)" : `Basic salary ${suffix}`)}
          {total ? null : amount("taxableAllowances", `Taxable allowances ${suffix}`)}
          {past
            ? amount("actualPaye", "PAYE deducted (total)", {
                placeholder: "Not known",
                hint: "Leave blank if you do not know it.",
              })
            : null}
          {past
            ? amount("actualNis", "Employee NIS deducted (total)", {
                placeholder: "Worked out from pay",
              })
            : null}
        </div>
        {past && period.actualPaye.trim() === ""
          ? check(
              "Estimate the PAYE from this pay",
              period.estimatePaye,
              (estimatePaye) => set({ estimatePaye }),
              "Uses standard PAYE and the TD1 setting below. The amount really deducted may differ.",
            )
          : null}
        <Disclosure title={`More pay details for period ${index + 1}`}>
          <div className="grid gap-4 pt-1 sm:grid-cols-2">
            {amount("nonTaxableAllowances", `Non-taxable allowances ${suffix}`)}
            {amount("oneOffTaxable", "Bonus, overtime and other taxable pay (total)", {
              hint: total ? "Only if not already in the taxable pay above." : undefined,
            })}
            {past
              ? amount("actualHealth", "Health Surcharge deducted (total)", {
                  placeholder: "Worked out from pay",
                })
              : select(
                  key("oneOffMonth"),
                  "Bonus or overtime paid in",
                  period.oneOffMonth,
                  [{ value: "", label: "Last month of the period" }, ...MONTHS],
                  (oneOffMonth) => set({ oneOffMonth }),
                )}
          </div>
        </Disclosure>
      </fieldset>
    );
  }

  const yearAmount = (
    name: YearAmount,
    label: string,
    options?: { hint?: string; placeholder?: string; age?: boolean },
  ) =>
    field(name, label, form.amounts[name], (value) =>
      onFormChange((current) => ({
        ...current,
        amounts: { ...current.amounts, [name]: value },
      })), options);

  async function copySummary() {
    if (!result) return;
    try {
      const rateLine = [
        ["PAYE", rates[11]?.paye?.effectiveFrom],
        ["NIS", rates[11]?.nisClasses[0]?.effectiveFrom],
        ["Health Surcharge", rates[11]?.health?.effectiveFrom],
      ]
        .map(([name, from]) => `${name} from ${formatDisplayDate(from)}`)
        .join(", ");
      await navigator.clipboard.writeText(
        `${summaryText(result, year, form.td1OnFile)}\nRates in December ${year}: ${rateLine}`,
      );
      toast.success("Summary copied.");
    } catch {
      toast.error("Could not copy. Your browser blocked it.");
    }
  }

  return (
    <div className="space-y-10">
      <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section aria-label="Calculation inputs" className="space-y-6">
          {modeToggle}
          <div className="grid gap-4 sm:grid-cols-2">
            {select(
              "year",
              "Income year",
              String(year),
              years.map((value) => ({ value: String(value), label: String(value) })),
              (value) => onYearChange(Number(value)),
            )}
            {select("scenario", "Situation", form.scenario, SCENARIOS, (scenario) =>
              onFormChange((current) => applyScenario(current, scenario)),
            )}
          </div>

          {form.periods.map(periodEditor)}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              onFormChange((current) => ({
                ...current,
                scenario: "CUSTOM",
                periods: [...current.periods, newPeriod("OTHER", "", "")],
              }))
            }
          >
            <Plus />
            Add period
          </Button>

          <div className="border-t border-border pt-5">
            {check(
              `TD1 on file for ${year}`,
              form.td1OnFile,
              (td1OnFile) => update({ td1OnFile }),
              form.td1OnFile
                ? "Standard PAYE includes the personal allowance and NIS relief."
                : "Standard PAYE is higher without a TD1. The year's tax still counts the allowance.",
            )}
          </div>
          <Disclosure title="Tax settings">
            <div className="space-y-5 pt-1">
              <div className="grid gap-4 sm:grid-cols-2">
                {yearAmount("personalAllowance", "Personal allowance (annual)", {
                  placeholder: "Full allowance",
                  hint: "Change only if BIR restricts it. Enter 0 if not eligible.",
                })}
                {yearAmount("pensionAnnual", "Pension contributions (annual)", {
                  hint: "Include every employer once.",
                })}
                {yearAmount("otherApprovedAnnual", "Other BIR-approved deductions (annual)", {
                  hint: "Use the latest approved amount for the year.",
                })}
                {yearAmount("taxCredits", "BIR-approved tax credits (annual)")}
                {yearAmount("age", "Age", {
                  age: true,
                  placeholder: "Not entered",
                  hint: "Changes NIS and Health Surcharge for young and older employees.",
                })}
              </div>
              {check(
                "Non-taxable allowances count for NIS and Health Surcharge",
                form.nonTaxableCountsForNis,
                (nonTaxableCountsForNis) => update({ nonTaxableCountsForNis }),
              )}
              {check(
                "Receiving an NIS retirement benefit",
                form.receivingNisRetirementBenefit,
                (receivingNisRetirementBenefit) => update({ receivingNisRetirementBenefit }),
                "Enter the age as well.",
              )}
            </div>
          </Disclosure>
          <Button type="button" variant="outline" onClick={() => onFormChange(newYearForm)}>
            <RotateCcw />
            Reset
          </Button>
        </section>

        <section
          aria-label="Calculation results"
          aria-busy={changingYear}
          className={cn("min-w-0 space-y-5", changingYear && "opacity-60")}
        >
          {outcome.kind === "noRates" ? (
            <PageAlert severity="error" title={outcome.message}>
              Choose another year, or add the rates under Statutory rates.
            </PageAlert>
          ) : outcome.kind === "invalid" ? (
            <p className="py-10 text-sm text-muted-foreground">
              Correct the marked fields to see the result.
            </p>
          ) : outcome.kind === "empty" ? (
            <p className="py-10 text-sm text-muted-foreground">
              Enter the pay for each period to see the year&apos;s tax.
            </p>
          ) : (
            <>
              {outcome.blank ? (
                <PageAlert severity="warning" title="A period has no pay">
                  Enter its pay, or remove it if there was none.
                </PageAlert>
              ) : null}
              <Results result={outcome.result} year={year} />
              <Button type="button" variant="outline" size="sm" onClick={copySummary}>
                <Copy />
                Copy summary
              </Button>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            {SIMULATION_LABEL}. Nothing is saved and no payslip changes.
          </p>
        </section>
      </div>
      {result ? <AnnualBreakdown result={result} year={year} /> : null}
    </div>
  );
}
