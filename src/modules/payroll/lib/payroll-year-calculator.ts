/**
 * Payroll Calculator, full year (client-safe, pure).
 *
 * Handles joining or leaving during the year, previous employers and pay
 * changes. Each month's NIS, Health Surcharge and standard PAYE come from the
 * live payslip engine; the year's tax comes from the same TD1 and PAYE
 * functions. Nothing here holds a rate, reads the database or writes anything.
 *
 * The reconciled PAYE is an estimate. It is not what BIR requires an employer
 * to deduct.
 */
import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { partMonthShares, type PartMonthMethod } from "@/src/modules/payroll/lib/pay-rules";
import { fromCents, roundToCents, sumMoney, toCents } from "@/src/modules/payroll/lib/money";
import {
  computePayeContribution,
  toPayeConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";
import {
  buildCalculatorPayslip,
  calculatorMonthBounds,
  calculatorPayslip,
  calculatorTd1Claim,
  EMPTY_CALCULATOR_INPUT,
  missingCalculatorRates,
  type CalculatorCoverage,
  type CalculatorInput,
  type CalculatorTd1,
} from "@/src/modules/payroll/lib/payroll-calculator";
import {
  exactDayFactor,
  prorateSegmentPay,
} from "@/src/modules/payroll/lib/payroll-period-adjustments";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import { limitsFromPayeConfig, resolveAnnualTd1 } from "@/src/modules/payroll/lib/td1-resolution";

/** Rates for each month of the year, January first. */
export type YearRates = StatutoryConfigBundle[];

/**
 * OTHER: another employer, before or alongside this one.
 * PAID: this employer, already paid.
 * EXPECTED: this employer, still to be paid.
 */
export type YearPeriodType = "OTHER" | "PAID" | "EXPECTED";
export type YearFigureSource = "CONFIRMED" | "DECLARED" | "ESTIMATED";

export type YearPeriod = {
  id: string;
  type: YearPeriodType;
  employer: string;
  /** Inclusive, YYYY-MM-DD. Dates outside the year are cut off. */
  start: string;
  end: string;
  /** MONTHLY: amounts are per month. TOTAL: amounts cover the whole period. */
  entry: "MONTHLY" | "TOTAL";
  basicSalary: number;
  taxableAllowances: number;
  nonTaxableAllowances: number;
  /** Bonus, overtime and other one-off taxable pay for the whole period. */
  oneOffTaxable: number;
  /** YYYY-MM the one-off amount is paid. Null: the period's last month. */
  oneOffMonth: string | null;
  /** Amounts already deducted over the period. Null: not known. */
  actualPaye: number | null;
  actualNis: number | null;
  actualHealth: number | null;
  /** Work out unknown PAYE from the pay. Otherwise it stays unknown. */
  estimatePaye: boolean;
  source: YearFigureSource;
};

export type YearInput = CalculatorTd1 & {
  year: number;
  periods: YearPeriod[];
  nonTaxableCountsForNis: boolean;
  age: number | null;
  receivingNisRetirementBenefit: boolean;
  /** How a part month is paid (Settings → Pay rules). Default: calendar days. */
  partMonth?: PartMonthMethod;
};

export type YearRow = {
  key: string;
  /** Inclusive dates the row covers. */
  start: string;
  end: string;
  kind: YearPeriodType | "NO_PAY";
  employer: string;
  source: YearFigureSource | null;
  basicSalary: number;
  taxableAllowances: number;
  nonTaxableAllowances: number;
  oneOffTaxable: number;
  gross: number;
  taxable: number;
  nisClass: string | null;
  nisEmployee: number;
  nisEmployer: number;
  health: number;
  nisEstimated: boolean;
  healthEstimated: boolean;
  /** Standard PAYE for months still to pay, otherwise PAYE deducted. Null: not known. */
  paye: number | null;
  payeEstimated: boolean;
  /** Null: not known, because earlier PAYE is not known. */
  reconciledPaye: number | null;
  net: number | null;
  cumulativeTaxable: number;
  cumulativePaye: number | null;
};

export type YearResult = {
  rows: YearRow[];
  otherEmployerTaxable: number;
  paidTaxable: number;
  expectedTaxable: number;
  annualTaxable: number;
  annualNis: number;
  personalAllowance: number;
  allowableNis: number;
  otherDeductions: number;
  totalDeductions: number;
  chargeableIncome: number;
  taxCredits: number;
  annualTax: number;
  /** Null: at least one period's PAYE is not known. */
  payeDeducted: number | null;
  payeEstimated: boolean;
  nisEstimated: boolean;
  /** Tax still to collect; never negative. */
  remainingTax: number | null;
  /** PAYE already deducted above the year's tax. */
  overpaid: number | null;
  remainingMonths: number;
  standardPaye: number | null;
  reconciledPaye: number | null;
  reconciledLastPaye: number | null;
  /** PAYE for the year if standard PAYE is used, less the year's tax. */
  standardDifference: number | null;
  /**
   * What live payroll takes in the first month still to pay, for someone who
   * joined this year with no verified previous-employer record. Null otherwise.
   */
  payrollWithoutRecord: number | null;
  warnings: string[];
};

export type YearProblem = { periodId: string | null; message: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(value: string, days: number): string {
  return new Date(Date.parse(`${value}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function inclusiveDays(start: string, end: string): number {
  return Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1;
}

const laterOf = (a: string, b: string) => (a > b ? a : b);
const earlierOf = (a: string, b: string) => (a < b ? a : b);

/** Reasons the year cannot be calculated. */
export function yearProblems(input: YearInput, rates: YearRates): YearProblem[] {
  const problems: YearProblem[] = [];
  const missing = new Set(rates.flatMap(missingCalculatorRates));
  if (rates.length !== 12 || missing.size > 0) {
    problems.push({
      periodId: null,
      message: `No ${[...missing].join(", ") || "statutory"} rates for part of ${input.year}.`,
    });
  }
  for (const period of input.periods) {
    const add = (message: string) => problems.push({ periodId: period.id, message });
    if (!isRealDate(period.start) || !isRealDate(period.end)) add("Enter both dates.");
    else if (period.end < period.start) add("The end date is before the start date.");
    else if (period.end < `${input.year}-01-01` || period.start > `${input.year}-12-31`)
      add(`These dates are outside ${input.year}.`);
  }
  return problems;
}

type Slice = {
  month: string;
  start: string;
  end: string;
  basicSalary: number;
  taxableAllowances: number;
  nonTaxableAllowances: number;
  oneOffTaxable: number;
};

type Dated = { period: YearPeriod; start: string; end: string; slices: Slice[] };

/** Cut a period into calendar months, pro-rated by day as payroll does. */
function datePeriod(period: YearPeriod, year: number, partMonth: PartMonthMethod = "CALENDAR_DAYS"): Dated {
  const start = laterOf(period.start, `${year}-01-01`);
  const end = earlierOf(period.end, `${year}-12-31`);
  const parts: Array<{ month: string; start: string; end: string; factor: number }> = [];
  for (let index = 1; index <= 12; index += 1) {
    const month = `${year}-${String(index).padStart(2, "0")}`;
    const bounds = calculatorMonthBounds(month);
    const first = bounds.start.toISOString().slice(0, 10);
    const last = bounds.end.toISOString().slice(0, 10);
    const from = laterOf(start, first);
    const to = earlierOf(end, last);
    if (from > to) continue;
    parts.push({
      month,
      start: from,
      end: to,
      factor: partMonthShares(partMonth, { start: first, end: last }, [{ start: from, end: to }]).shares[0]!,
    });
  }
  const totalFactor = parts.reduce((sum, part) => sum + part.factor, 0);
  const oneOffMonth =
    parts.find((part) => part.month === period.oneOffMonth)?.month ?? parts.at(-1)!.month;
  const used = [0, 0, 0];

  const slices = parts.map((part, index) => {
    let amounts: number[];
    if (period.entry === "TOTAL") {
      // Spread evenly by day; the last month takes the rounding cents.
      amounts = [
        period.basicSalary,
        period.taxableAllowances,
        period.nonTaxableAllowances,
      ].map((amount, column) => {
        const share =
          index === parts.length - 1
            ? toCents(amount) - used[column]!
            : toCents((amount * part.factor) / totalFactor);
        used[column]! += share;
        return fromCents(share);
      });
    } else {
      const pay = prorateSegmentPay({
        baseSalary: period.basicSalary,
        allowances: [period.taxableAllowances, period.nonTaxableAllowances],
        factor: part.factor,
      });
      amounts = [pay.baseSalary, ...pay.allowances];
    }
    return {
      month: part.month,
      start: part.start,
      end: part.end,
      basicSalary: amounts[0]!,
      taxableAllowances: amounts[1]!,
      nonTaxableAllowances: amounts[2]!,
      oneOffTaxable: part.month === oneOffMonth ? period.oneOffTaxable : 0,
    };
  });
  return { period, start, end, slices };
}

type MonthPay = Omit<Slice, "start" | "end"> & {
  start: string;
  end: string;
  taxable: number;
  gross: number;
  input: CalculatorInput;
  coverage: CalculatorCoverage;
  payslip: PayslipPreview;
};

/** One employer's month, through the live payslip engine. */
function payMonth(slices: Slice[], input: YearInput, rates: YearRates): MonthPay {
  const total = (pick: (slice: Slice) => number) => sumMoney(...slices.map(pick));
  const month = slices[0]!.month;
  const basicSalary = total((slice) => slice.basicSalary);
  const taxableAllowances = total((slice) => slice.taxableAllowances);
  const nonTaxableAllowances = total((slice) => slice.nonTaxableAllowances);
  const oneOffTaxable = total((slice) => slice.oneOffTaxable);
  const calculatorInput: CalculatorInput = {
    ...EMPTY_CALCULATOR_INPUT,
    basicSalary,
    taxableAllowances: sumMoney(taxableAllowances, oneOffTaxable),
    nonTaxableAllowances,
    nonTaxableCountsForNis: input.nonTaxableCountsForNis,
    age: input.age,
    receivingNisRetirementBenefit: input.receivingNisRetirementBenefit,
  };
  const coverage = slices.map((slice) => ({
    startDate: slice.start,
    endDate: slice.end,
    taxableEarnings: sumMoney(
      slice.basicSalary,
      slice.taxableAllowances,
      input.nonTaxableCountsForNis ? slice.nonTaxableAllowances : 0,
    ),
  }));
  return {
    month,
    start: slices.reduce((first, slice) => earlierOf(first, slice.start), slices[0]!.start),
    end: slices.reduce((last, slice) => laterOf(last, slice.end), slices[0]!.end),
    basicSalary,
    taxableAllowances,
    nonTaxableAllowances,
    oneOffTaxable,
    taxable: sumMoney(basicSalary, taxableAllowances, oneOffTaxable),
    gross: sumMoney(basicSalary, taxableAllowances, nonTaxableAllowances, oneOffTaxable),
    input: calculatorInput,
    coverage,
    payslip: calculatorPayslip(calculatorInput, ratesFor(month, rates), month, {
      coverage,
      td1: input,
    }),
  };
}

function ratesFor(month: string, rates: YearRates): StatutoryConfigBundle {
  return rates[Number(month.slice(5)) - 1]!;
}

const deduction = (payslip: PayslipPreview, label: string) =>
  payslip.deductions.find((line) => line.label === label)?.amount ?? 0;
const payeOf = (pay: MonthPay) => deduction(pay.payslip, "PAYE (income tax)");
const nisOf = (pay: MonthPay) => deduction(pay.payslip, "NIS (employee)");
const healthOf = (pay: MonthPay) => deduction(pay.payslip, "Health Surcharge");
const employerNisOf = (pay: MonthPay) =>
  sumMoney(...pay.payslip.employerContributions.map((line) => line.amount));

function rowFor(
  months: MonthPay[],
  key: string,
  kind: YearPeriodType,
  employer: string,
  source: YearFigureSource | null,
): YearRow {
  const total = (pick: (pay: MonthPay) => number) => sumMoney(...months.map(pick));
  const classes = [
    ...new Set(
      months.map(({ payslip }) =>
        payslip.nis && !payslip.nis.belowMinimum ? (payslip.nis.classCode ?? "Mixed") : null,
      ),
    ),
  ].filter((code): code is string => code != null);
  return {
    key,
    start: months[0]!.start,
    end: months.at(-1)!.end,
    kind,
    employer,
    source,
    basicSalary: total((pay) => pay.basicSalary),
    taxableAllowances: total((pay) => pay.taxableAllowances),
    nonTaxableAllowances: total((pay) => pay.nonTaxableAllowances),
    oneOffTaxable: total((pay) => pay.oneOffTaxable),
    gross: total((pay) => pay.gross),
    taxable: total((pay) => pay.taxable),
    nisClass: classes.length > 0 ? classes.join(", ") : null,
    nisEmployee: total(nisOf),
    nisEmployer: total(employerNisOf),
    health: total(healthOf),
    nisEstimated: kind !== "EXPECTED",
    healthEstimated: kind !== "EXPECTED",
    paye: total(payeOf),
    payeEstimated: kind !== "EXPECTED",
    reconciledPaye: null,
    net: null,
    cumulativeTaxable: 0,
    cumulativePaye: null,
  };
}

/** Split an amount into equal months, with the rounding cents on the last. */
export function splitRemainingTax(amount: number, months: number): number[] {
  if (months <= 0) return [];
  const cents = toCents(Math.max(0, amount));
  const each = Math.round(cents / months);
  // Rounding up tiny amounts could take more than there is to collect.
  const regular = each * (months - 1) > cents ? Math.floor(cents / months) : each;
  return Array.from({ length: months }, (_, index) =>
    fromCents(index === months - 1 ? cents - regular * (months - 1) : regular),
  );
}

/** Ranges of the year with no period, from the first day to the last. */
function gapRanges(dated: Dated[], year: number): Array<{ start: string; end: string }> {
  const gaps: Array<{ start: string; end: string }> = [];
  let next = `${year}-01-01`;
  for (const { start, end } of [...dated].sort((a, b) => a.start.localeCompare(b.start))) {
    if (start > next) gaps.push({ start: next, end: addDays(start, -1) });
    if (end >= next) next = addDays(end, 1);
  }
  if (next <= `${year}-12-31`) gaps.push({ start: next, end: `${year}-12-31` });
  return gaps;
}

function overlapWarnings(dated: Dated[]): string[] {
  let sameEmployer = false;
  let twoEmployers = false;
  dated.forEach((first, index) => {
    for (const second of dated.slice(index + 1)) {
      if (first.start > second.end || second.start > first.end) continue;
      const bothHere = first.period.type !== "OTHER" && second.period.type !== "OTHER";
      const names = [first, second].map(({ period }) => period.employer.trim().toLowerCase());
      const sameOther =
        first.period.type === "OTHER" &&
        second.period.type === "OTHER" &&
        names[0] !== "" &&
        names[0] === names[1];
      if (bothHere || sameOther) sameEmployer = true;
      else twoEmployers = true;
    }
  });
  const warnings: string[] = [];
  if (sameEmployer)
    warnings.push("Two periods with the same employer overlap. Check that pay is not counted twice.");
  if (twoEmployers)
    warnings.push(
      "Two jobs overlap. With two jobs at the same time, the employee's TD1 needs BIR approval, and BIR tells each employer what allowance to use.",
    );
  return warnings;
}

/** The year's position. Call `yearProblems` first; this expects valid input. */
export function calculateYear(input: YearInput, rates: YearRates): YearResult {
  const dated = input.periods.map((period) => datePeriod(period, input.year, input.partMonth));
  const warnings = overlapWarnings(dated);
  const rows: YearRow[] = [];

  for (const { period, slices } of dated) {
    if (period.type === "EXPECTED") continue;
    const row = rowFor(
      slices.map((slice) => payMonth([slice], input, rates)),
      period.id,
      period.type,
      period.employer.trim(),
      period.source,
    );
    if (period.actualNis != null) {
      row.nisEmployee = period.actualNis;
      row.nisEstimated = false;
    }
    if (period.actualHealth != null) {
      row.health = period.actualHealth;
      row.healthEstimated = false;
    }
    if (period.actualPaye != null) {
      row.paye = period.actualPaye;
      row.payeEstimated = false;
    } else if (!period.estimatePaye) {
      row.paye = null;
      row.payeEstimated = false;
    }
    row.reconciledPaye = row.paye;
    rows.push(row);
  }

  const expectedSlices = dated
    .filter(({ period }) => period.type === "EXPECTED")
    .flatMap(({ slices }) => slices);
  const expected = [...new Set(expectedSlices.map((slice) => slice.month))]
    .sort()
    .map((month) =>
      payMonth(
        expectedSlices.filter((slice) => slice.month === month),
        input,
        rates,
      ),
    )
    .filter((pay) => pay.gross > 0);
  const expectedRows = expected.map((pay) => rowFor([pay], pay.month, "EXPECTED", "", null));
  rows.push(...expectedRows);

  const totalOf = (
    pick: (row: YearRow) => number,
    kind?: YearPeriodType,
  ) => sumMoney(...rows.filter((row) => !kind || row.kind === kind).map(pick));

  const annualTaxable = totalOf((row) => row.taxable);
  const annualNis = totalOf((row) => row.nisEmployee);
  const payeConfig = toPayeConfigInput(rates[11]!.paye!);
  // The year's tax uses the allowance the person is entitled to. A missing TD1
  // changes what is withheld each month, not the tax for the year.
  const td1 = resolveAnnualTd1({
    claim: {
      ...calculatorTd1Claim({ ...input, td1OnFile: true }),
      projectedEmployeeNisAnnual: annualNis,
    },
    limits: limitsFromPayeConfig(payeConfig),
  });
  const annual = computePayeContribution({
    monthlyTaxableEarnings: 0,
    annualTaxableEarnings: annualTaxable,
    config: payeConfig,
    td1,
  });
  warnings.push(...td1.warnings);

  const past = rows.filter((row) => row.kind !== "EXPECTED");
  const payeDeducted = past.some((row) => row.paye == null)
    ? null
    : sumMoney(...past.map((row) => row.paye ?? 0));
  const balance = payeDeducted == null ? null : roundToCents(annual.annualTax - payeDeducted);
  const remainingTax = balance == null ? null : Math.max(0, balance);
  const split = remainingTax == null ? null : splitRemainingTax(remainingTax, expected.length);
  expectedRows.forEach((row, index) => {
    row.reconciledPaye = split?.[index] ?? null;
  });

  for (const gap of gapRanges(dated, input.year)) {
    rows.push({
      ...EMPTY_ROW,
      key: `gap-${gap.start}`,
      start: gap.start,
      end: gap.end,
    });
  }
  rows.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  let taxableToDate = 0;
  let payeToDate: number | null = 0;
  for (const row of rows) {
    taxableToDate = sumMoney(taxableToDate, row.taxable);
    payeToDate =
      payeToDate == null || row.reconciledPaye == null
        ? null
        : sumMoney(payeToDate, row.reconciledPaye);
    row.cumulativeTaxable = taxableToDate;
    row.cumulativePaye = payeToDate;
    row.net =
      row.reconciledPaye == null
        ? null
        : roundToCents(row.gross - row.nisEmployee - row.health - row.reconciledPaye);
  }

  if (expectedRows.some((row) => row.net != null && row.net < 0))
    warnings.push("The reconciled PAYE is more than the pay left in at least one month.");
  if (new Set(rates.map((bundle) => JSON.stringify(payeRules(bundle)))).size > 1)
    warnings.push(
      `PAYE rates change during ${input.year}. The year's tax uses the rates in effect in December.`,
    );

  const standardTotal = sumMoney(...expectedRows.map((row) => row.paye ?? 0));
  return {
    rows,
    otherEmployerTaxable: totalOf((row) => row.taxable, "OTHER"),
    paidTaxable: totalOf((row) => row.taxable, "PAID"),
    expectedTaxable: totalOf((row) => row.taxable, "EXPECTED"),
    annualTaxable,
    annualNis,
    personalAllowance: td1.personalAllowance,
    allowableNis: td1.allowableNis,
    otherDeductions: roundToCents(
      td1.annualDeductionsApplied - td1.personalAllowance - td1.allowableNis,
    ),
    totalDeductions: td1.annualDeductionsApplied,
    chargeableIncome: annual.chargeableIncome,
    taxCredits: td1.taxCreditsApplied,
    annualTax: annual.annualTax,
    payeDeducted,
    payeEstimated: past.some((row) => row.payeEstimated),
    nisEstimated: past.some((row) => row.nisEstimated && row.gross > 0),
    remainingTax,
    overpaid: balance == null ? null : Math.max(0, -balance),
    remainingMonths: expected.length,
    standardPaye: expectedRows[0]?.paye ?? null,
    reconciledPaye: split?.[0] ?? null,
    reconciledLastPaye: split?.at(-1) ?? null,
    standardDifference:
      payeDeducted == null ? null : roundToCents(payeDeducted + standardTotal - annual.annualTax),
    payrollWithoutRecord: livePayrollPaye(input, rates, dated, rows, expected[0]),
    warnings: [...new Set(warnings)],
  };
}

const EMPTY_ROW: YearRow = {
  key: "",
  start: "",
  end: "",
  kind: "NO_PAY",
  employer: "",
  source: null,
  basicSalary: 0,
  taxableAllowances: 0,
  nonTaxableAllowances: 0,
  oneOffTaxable: 0,
  gross: 0,
  taxable: 0,
  nisClass: null,
  nisEmployee: 0,
  nisEmployer: 0,
  health: 0,
  nisEstimated: false,
  healthEstimated: false,
  paye: 0,
  payeEstimated: false,
  reconciledPaye: 0,
  net: 0,
  cumulativeTaxable: 0,
  cumulativePaye: null,
};

function payeRules({ paye }: StatutoryConfigBundle) {
  if (!paye) return null;
  const rules = toPayeConfigInput(paye);
  return {
    ...rules,
    brackets: rules.brackets.map(({ upToAmount, ratePercent }) => [upToAmount, ratePercent]),
  };
}

/** The first unpaid month as live payroll runs it for someone hired this year. */
function livePayrollPaye(
  input: YearInput,
  rates: YearRates,
  dated: Dated[],
  rows: YearRow[],
  first: MonthPay | undefined,
): number | null {
  const here = dated.filter(({ period }) => period.type !== "OTHER");
  if (!first || here.length === 0 || here.length === dated.length) return null;
  const hired = here.map(({ start }) => start).sort()[0]!;
  if (hired === `${input.year}-01-01`) return null;
  const paid = rows.filter((row) => row.kind === "PAID");
  if (paid.some((row) => row.paye == null)) return null;
  const payslip = buildCalculatorPayslip(
    first.input,
    ratesFor(first.month, rates),
    first.month,
    0,
    {
      coverage: first.coverage,
      td1: input,
      yearToDate: {
        employmentStartDate: hired,
        currentEmployerTaxableYtd: sumMoney(...paid.map((row) => row.taxable)),
        currentEmployerPayePaidYtd: sumMoney(...paid.map((row) => row.paye ?? 0)),
        currentEmployerNisPaidYtd: sumMoney(...paid.map((row) => row.nisEmployee)),
      },
    },
  );
  return deduction(payslip, "PAYE (income tax)");
}
