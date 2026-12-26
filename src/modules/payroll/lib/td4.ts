/**
 * TD4 (PAYE Annual Return Supplementary) for Trinidad and Tobago: one record
 * per employee per income year, built from POSTED payslips. Client-safe, no
 * Prisma.
 *
 * File layout: the Inland Revenue Division's "TD-4 Supplementary Record" for
 * e-Tax (27 fields, no header row, no quotes, no commas inside fields, BIR
 * numbers padded to ten digits). Checked against ird.gov.tt, 5 Dec 2026.
 * Deadline: TD4 certificates to employees and the TD4 Summary to the Board
 * of Inland Revenue by 28 February of the following year.
 */

import { addCents, fromCents, toCents } from "@/src/modules/payroll/lib/money";

export const TD4_TYPES = ["Income", "Pension", "Severance"] as const;
export type Td4Type = (typeof TD4_TYPES)[number];

export function parseTd4Type(value: unknown): Td4Type {
  return (TD4_TYPES as readonly unknown[]).includes(value) ? (value as Td4Type) : "Income";
}

/** The 27 fields of the e-Tax TD-4 Supplementary Record, in file order. */
export const TD4_FIELDS = [
  { key: "incomeYear", name: "Income Year", required: true },
  { key: "employerBirNumber", name: "Employer BIR Number", required: true },
  { key: "employerPayeNumber", name: "Employer PAYE Number", required: true },
  { key: "employeeBirNumber", name: "Employee BIR Number", required: true },
  { key: "employeeName", name: "Employee Name", required: true },
  { key: "employeeAddress", name: "Employee Address", required: true },
  { key: "employeeNisNumber", name: "Employee NIS Number", required: false },
  { key: "totalDeductions", name: "Total Deductions", required: false },
  { key: "weeksEmployed", name: "Weeks Employed", required: false },
  { key: "remuneration", name: "Remuneration", required: false },
  { key: "commission", name: "Commission", required: false },
  { key: "allowanceIt76", name: "Allowance (IT 76)", required: false },
  { key: "travelAllowance", name: "Travel Allowance", required: false },
  { key: "otherAllowance", name: "Other Allowance", required: false },
  { key: "previousIncome", name: "Previous Income", required: false },
  { key: "savingsPlan", name: "Savings Plan", required: false },
  { key: "grossEarnings", name: "Gross Earnings", required: true },
  { key: "employerContributions", name: "Employer Contributions", required: false },
  { key: "travelDispensation", name: "Travel Dispensation", required: false },
  { key: "employeeContributions", name: "Employee Contributions", required: false },
  { key: "nisDeducted", name: "NIS Deducted", required: false },
  { key: "incomeTax", name: "Income Tax", required: false },
  { key: "healthSurchargeWeeks", name: "Total Health Surcharge Weeks", required: false },
  { key: "healthSurchargeWeeksHigher", name: "Health Surcharge Weeks @ $8.25", required: false },
  { key: "healthSurchargeWeeksLower", name: "Health Surcharge Weeks @ $4.80", required: false },
  { key: "healthSurchargeAmount", name: "Health Surcharge Amount", required: false },
  { key: "td4Type", name: "TD4 Type", required: true },
] as const;

export type Td4FieldKey = (typeof TD4_FIELDS)[number]["key"];

/** Amount fields (money, two decimals in the file). */
const AMOUNT_KEYS = new Set<Td4FieldKey>([
  "totalDeductions",
  "remuneration",
  "commission",
  "allowanceIt76",
  "travelAllowance",
  "otherAllowance",
  "previousIncome",
  "savingsPlan",
  "grossEarnings",
  "employerContributions",
  "travelDispensation",
  "employeeContributions",
  "nisDeducted",
  "incomeTax",
  "healthSurchargeAmount",
]);

export type Td4Record = {
  employeeId: string;
  employeeNumber: string;
  incomeYear: number;
  employerBirNumber: string;
  employerPayeNumber: string;
  employeeBirNumber: string;
  employeeName: string;
  employeeAddress: string;
  employeeNisNumber: string;
  totalDeductions: number | null;
  weeksEmployed: number;
  remuneration: number;
  commission: number | null;
  allowanceIt76: number | null;
  travelAllowance: number;
  otherAllowance: number;
  previousIncome: number | null;
  savingsPlan: number | null;
  grossEarnings: number;
  employerContributions: number | null;
  travelDispensation: number | null;
  employeeContributions: number | null;
  nisDeducted: number;
  incomeTax: number;
  healthSurchargeWeeks: number;
  healthSurchargeWeeksHigher: number;
  healthSurchargeWeeksLower: number;
  healthSurchargeAmount: number;
  td4Type: Td4Type;
  /** ISO date weeks employed are counted from (when we started paying them in the year). Not in the file. */
  weeksFrom?: string;
};

/** One posted payslip, reduced to what the TD4 needs. */
export type Td4PayslipInput = {
  grossPay: number;
  allowancesTotal: number;
  paye: number;
  nisEmployee: number;
  earnings: Array<{ label: string; amount: number; approvedExempt?: number; code?: string | null }>;
  /** The Health Surcharge worked out for the payslip (rate and weeks). */
  health: { tier: "HIGHER" | "LOWER" | "EXEMPT"; weeksInPeriod: number; periodAmount: number } | null;
  /** The Health Surcharge taken from the pay. Differs from `health` when someone set it by hand; absent = as worked out. */
  healthDeducted?: number;
};

export const EXPENSE_REIMBURSEMENT_PREFIX = "expense reimbursement";

function isExpenseLine(label: string) {
  return label.trim().toLowerCase().startsWith(EXPENSE_REIMBURSEMENT_PREFIX);
}

/** The TD4 field a payslip earning line is reported in (see `td4-mapping.ts`). */
export type Td4LineField =
  | "remuneration"
  | "commission"
  | "allowanceIt76"
  | "travelAllowance"
  | "otherAllowance"
  | "previousIncome"
  | "notReported";

/**
 * The field used when no pay item settings are passed: the rules before
 * Payroll → Settings → TD4 pay items existed (travel by name, expense
 * reimbursements left out, the rest remuneration; contract allowances are
 * split out by `allowancesTotal`).
 */
function legacyField(label: string): Td4LineField {
  if (isExpenseLine(label)) return "notReported";
  if (/travel/i.test(label)) return "travelAllowance";
  return "remuneration";
}

export type Td4Totals = {
  grossEarningsCents: number;
  remunerationCents: number;
  commissionCents: number;
  allowanceIt76Cents: number;
  travelCents: number;
  otherAllowanceCents: number;
  previousIncomeCents: number;
  payeCents: number;
  nisCents: number;
  healthCents: number;
  healthWeeksHigher: number;
  healthWeeksLower: number;
  /** Payslips whose hand-set Health Surcharge isn't a whole number of weeks: their weeks are left out. */
  healthWeeksToCheck: number;
  /** Approved travelling dispensation. Not filled from other non-taxable lines. */
  travelDispensationCents: number;
};

export function emptyTd4Totals(): Td4Totals {
  return {
    grossEarningsCents: 0,
    remunerationCents: 0,
    commissionCents: 0,
    allowanceIt76Cents: 0,
    travelCents: 0,
    otherAllowanceCents: 0,
    previousIncomeCents: 0,
    payeCents: 0,
    nisCents: 0,
    healthCents: 0,
    healthWeeksHigher: 0,
    healthWeeksLower: 0,
    healthWeeksToCheck: 0,
    travelDispensationCents: 0,
  };
}

const FIELD_TOTAL: Record<Exclude<Td4LineField, "notReported">, keyof Td4Totals> = {
  remuneration: "remunerationCents",
  commission: "commissionCents",
  allowanceIt76: "allowanceIt76Cents",
  travelAllowance: "travelCents",
  otherAllowance: "otherAllowanceCents",
  previousIncome: "previousIncomeCents",
};

/**
 * Sum one employee's posted payslips for the year. With `fieldFor` (the pay
 * item settings) every earning line goes to its chosen TD4 field and Gross
 * Earnings is the sum of the reported fields. Without it, the earlier rules
 * apply: expense reimbursements are left out, travel lines go to Travel
 * Allowance, other contract allowances to Other Allowance, the rest is
 * Remuneration.
 */
export function sumTd4Payslips(slips: Td4PayslipInput[], fieldFor?: (label: string, code?: string | null) => Td4LineField): Td4Totals {
  const totals = emptyTd4Totals();
  for (const slip of slips) {
    if (fieldFor) {
      for (const line of slip.earnings) {
        const field = fieldFor(line.label, line.code);
        if (field === "notReported") continue;
        const cents = toCents(line.amount);
        totals[FIELD_TOTAL[field]] = addCents(totals[FIELD_TOTAL[field]], cents);
        totals.grossEarningsCents = addCents(totals.grossEarningsCents, cents);
        if (field === "travelAllowance") {
          const exempt = Math.min(cents, Math.max(0, toCents(line.approvedExempt ?? 0)));
          totals.travelDispensationCents = addCents(totals.travelDispensationCents, exempt);
        }
      }
    } else {
      const lineCents = (field: Td4LineField) =>
        slip.earnings.filter((line) => legacyField(line.label) === field).reduce((sum, line) => addCents(sum, toCents(line.amount)), 0);
      const expenseCents = lineCents("notReported");
      const travelCents = lineCents("travelAllowance");
      const grossCents = Math.max(0, toCents(slip.grossPay) - expenseCents);
      const otherCents = Math.max(0, Math.min(grossCents - travelCents, toCents(slip.allowancesTotal) - travelCents));
      totals.grossEarningsCents += grossCents;
      totals.travelCents += travelCents;
      totals.otherAllowanceCents += otherCents;
      totals.remunerationCents += Math.max(0, grossCents - travelCents - otherCents);
    }
    totals.payeCents += toCents(slip.paye);
    totals.nisCents += toCents(slip.nisEmployee);
    const health = td4SlipHealth(slip);
    totals.healthCents += health.cents;
    if (health.weeks) {
      totals.healthWeeksHigher += health.weeks.higher;
      totals.healthWeeksLower += health.weeks.lower;
    } else {
      totals.healthWeeksToCheck += 1;
    }
  }
  return totals;
}

/** Weekly Health Surcharge, in cents, at the higher and lower rate (TD4 field names). */
export const HEALTH_SURCHARGE_WEEKLY_CENTS = { higher: 825, lower: 480 } as const;

/**
 * Health Surcharge weeks for an amount without its own weeks (an opening
 * balance, or an amount set by hand):
 * whole weeks at one rate, or null when the amount isn't a whole number of
 * weeks at either rate (someone has to check it). A correction that gives
 * Health Surcharge back takes its weeks off.
 */
export function healthWeeksFromAmount(cents: number): { higher: number; lower: number } | null {
  if (cents === 0) return { higher: 0, lower: 0 };
  if (cents % HEALTH_SURCHARGE_WEEKLY_CENTS.higher === 0) return { higher: cents / HEALTH_SURCHARGE_WEEKLY_CENTS.higher, lower: 0 };
  if (cents % HEALTH_SURCHARGE_WEEKLY_CENTS.lower === 0) return { higher: 0, lower: cents / HEALTH_SURCHARGE_WEEKLY_CENTS.lower };
  return null;
}

/**
 * One payslip's Health Surcharge for the TD4: the amount taken from the pay,
 * and its weeks. When someone set the amount by hand, the weeks follow that
 * amount; null weeks means it isn't a whole number of weeks at either rate.
 */
export function td4SlipHealth(slip: Pick<Td4PayslipInput, "health" | "healthDeducted">): { cents: number; weeks: { higher: number; lower: number } | null } {
  const worked = slip.health && slip.health.tier !== "EXEMPT" && slip.health.periodAmount > 0 ? slip.health : null;
  const workedCents = worked ? toCents(worked.periodAmount) : 0;
  const cents = slip.healthDeducted == null ? workedCents : toCents(slip.healthDeducted);
  if (cents !== workedCents) return { cents, weeks: healthWeeksFromAmount(cents) };
  if (!worked) return { cents: 0, weeks: { higher: 0, lower: 0 } };
  return {
    cents,
    weeks: worked.tier === "HIGHER" ? { higher: worked.weeksInPeriod, lower: 0 } : { higher: 0, lower: worked.weeksInPeriod },
  };
}

/** A verified opening year-to-date balance: pay from this employer before EdgeConnect. */
export type Td4OpeningBalance = {
  grossPayCents: number;
  payeCents: number;
  nisCents: number;
  healthCents: number;
};

/**
 * Add an opening balance to the year's totals. Its gross pay is reported as
 * Remuneration (the balance has no breakdown). Returns false when its Health
 * Surcharge weeks can't be worked out from the amount.
 */
export function addTd4OpeningBalance(totals: Td4Totals, opening: Td4OpeningBalance): boolean {
  totals.remunerationCents = addCents(totals.remunerationCents, opening.grossPayCents);
  totals.grossEarningsCents = addCents(totals.grossEarningsCents, opening.grossPayCents);
  totals.payeCents = addCents(totals.payeCents, opening.payeCents);
  totals.nisCents = addCents(totals.nisCents, opening.nisCents);
  totals.healthCents = addCents(totals.healthCents, opening.healthCents);
  const weeks = healthWeeksFromAmount(opening.healthCents);
  if (!weeks) return false;
  totals.healthWeeksHigher += weeks.higher;
  totals.healthWeeksLower += weeks.lower;
  return true;
}

/** ISO date (YYYY-MM-DD) of every Monday in [start, end]. */
function mondaysBetween(start: Date, end: Date): number {
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const last = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  while (cursor.getUTCDay() !== 1) cursor.setUTCDate(cursor.getUTCDate() + 1);
  let count = 0;
  while (cursor.getTime() <= last) {
    count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return count;
}

/**
 * Weeks employed in the income year (Mondays from `startDate` to the leaving
 * date or year end), 0–52. `startDate` is when this employer started paying
 * the person (see `td4PaidFromDate`), not necessarily the hire date.
 */
export function weeksEmployedInYear(year: number, startDate: Date | null, terminationDate: Date | null): number {
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const start = startDate && startDate > yearStart ? startDate : yearStart;
  const end = terminationDate && terminationDate < yearEnd ? terminationDate : yearEnd;
  if (end < start) return 0;
  return Math.min(52, mondaysBetween(start, end));
}

/**
 * When this employer started paying the person in the income year.
 * Pay from a previous employer is that employer's TD4, so by default the
 * year starts at the first EdgeConnect payslip (or the hire date, if later).
 * When we also paid them before EdgeConnect (an opening balance, or the
 * answer "yes"), it starts at the hire date or 1 January.
 */
export function td4PaidFromDate(input: {
  year: number;
  hireDate: Date | null;
  firstPayslipPeriodStart: Date | null;
  paidBeforeEdgeConnect: boolean;
}): Date {
  const yearStart = new Date(Date.UTC(input.year, 0, 1));
  const later = (a: Date, b: Date | null) => (b && b > a ? b : a);
  const fromHire = later(yearStart, input.hireDate);
  if (input.paidBeforeEdgeConnect || !input.firstPayslipPeriodStart) return fromHire;
  return later(input.firstPayslipPeriodStart, input.hireDate);
}

/** True when the hire date is before the first EdgeConnect payslip in the year, so someone must say whether we paid them in between. */
export function td4NeedsPaidBeforeAnswer(input: { year: number; hireDate: Date | null; firstPayslipPeriodStart: Date | null }): boolean {
  if (!input.firstPayslipPeriodStart) return false;
  const yearStart = new Date(Date.UTC(input.year, 0, 1));
  const start = input.hireDate && input.hireDate > yearStart ? input.hireDate : yearStart;
  return start < input.firstPayslipPeriodStart;
}

/** Digits only; BIR numbers padded with leading zeros to ten digits. */
export function normaliseBirNumber(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits || digits.length > 10) return digits;
  return digits.padStart(10, "0");
}

export function isValidBirNumber(value: string): boolean {
  return /^\d{10}$/.test(value) && !/^(\d)\1+$/.test(value);
}

/** Employer PAYE account: twelve characters, starting "PYE-". */
export function normalisePayeNumber(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidPayeNumber(value: string): boolean {
  return /^PYE-[A-Z0-9]{8}$/.test(value);
}

/**
 * NIS numbers are nine digits; the first and third are 0 or 1 (NIBTT).
 * Numbers kept without their leading zero (eight digits, e.g. typed into a
 * spreadsheet) are padded back to nine, as BIR numbers are padded to ten.
 */
export function normaliseNisNumber(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length === 8 ? `0${digits}` : digits;
}

export function isValidNisNumber(value: string): boolean {
  return /^[01]\d[01]\d{6}$/.test(value);
}

/** Text for the file: commas, quotes and line breaks become spaces. */
export function td4Text(value: string): string {
  return value.replace(/[,"\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

export type Td4AmountRounding = "cents" | "dollars";

function formatAmount(value: number | null, rounding: Td4AmountRounding): string {
  if (value == null) return "";
  if (rounding === "dollars") return String(Math.round(value));
  return (Math.round(value * 100) / 100).toFixed(2);
}

/** One record as the 27 file fields, in order. */
export function td4RecordFields(record: Td4Record, rounding: Td4AmountRounding = "cents"): string[] {
  return TD4_FIELDS.map(({ key }) => {
    const value = record[key];
    if (AMOUNT_KEYS.has(key)) return formatAmount(value as number | null, rounding);
    if (typeof value === "number") return String(value);
    return td4Text(String(value ?? ""));
  });
}

/** The e-Tax upload file: no header row, no quotes, CRLF line ends. */
export function buildTd4EtaxFile(records: Td4Record[], rounding: Td4AmountRounding = "cents"): string {
  return records.map((record) => td4RecordFields(record, rounding).join(",")).join("\r\n") + (records.length ? "\r\n" : "");
}

/** Merge-field names for IRD's Word template: the field names without spaces or symbols. */
export function td4MergeFieldName(name: string): string {
  return name.replace(/@\s*\$?([\d.]+)/, "At$1").replace(/[^A-Za-z0-9]+/g, "").replace(/\./g, "");
}

/** Mail-merge file for IRD's TD4 Word template: header row of merge-field names. */
export function buildTd4MergeFile(records: Td4Record[]): string {
  const header = TD4_FIELDS.map((field) => td4MergeFieldName(field.name)).join(",");
  const rows = records.map((record) => td4RecordFields(record, "cents").join(","));
  return [header, ...rows].join("\r\n") + "\r\n";
}

/**
 * A "thing to fix". Errors stop the return being ready; warnings are worth
 * checking but don't; questions need an answer (they count as errors).
 */
export type Td4IssueKind = "error" | "warning" | "question";
export type Td4Issue = { employeeId: string | null; employeeName: string; message: string; kind?: Td4IssueKind; href?: string };

export function blocksTd4(issue: Td4Issue): boolean {
  return (issue.kind ?? "error") !== "warning";
}

/** Problems that would make e-Tax reject the file, per record and for the employer. */
export function checkTd4Records(input: {
  employerBirNumber: string;
  employerPayeNumber: string;
  records: Td4Record[];
}): Td4Issue[] {
  const issues: Td4Issue[] = [];
  if (!isValidBirNumber(input.employerBirNumber)) {
    issues.push({ employeeId: null, employeeName: "Employer", message: "Employer BIR number is missing or not ten digits (Settings → Employer & TD4 filing)." });
  }
  if (!isValidPayeNumber(input.employerPayeNumber)) {
    issues.push({ employeeId: null, employeeName: "Employer", message: "Employer PAYE account number is missing or not in the form PYE-XXXXXXXX." });
  }
  for (const record of input.records) {
    const who = { employeeId: record.employeeId, employeeName: record.employeeName };
    if (!isValidBirNumber(record.employeeBirNumber)) issues.push({ ...who, message: "BIR number missing or not a valid ten-digit number." });
    if (!record.employeeAddress) issues.push({ ...who, message: "Address missing." });
    if (record.employeeNisNumber && !isValidNisNumber(record.employeeNisNumber)) issues.push({ ...who, message: "NIS number is not nine digits (first and third digit 0 or 1); it will be left blank." });
    if (record.td4Type === "Income" && record.weeksEmployed <= 0) issues.push({ ...who, message: "No weeks employed in the year (check the hire and leaving dates)." });
    if (record.healthSurchargeWeeks > record.weeksEmployed) issues.push({ ...who, kind: "warning", message: `Health Surcharge is for ${record.healthSurchargeWeeks} weeks but they were employed for ${record.weeksEmployed}; check the start date.` });
  }
  return issues;
}

export function centsToAmount(cents: number) {
  return fromCents(cents);
}

/** One earning line of a payslip and where it went on the TD4. */
export type Td4LineBreakdown = { label: string; field: Td4LineField; cents: number };

/** One payslip split into TD4 fields (cents), for "where does this figure come from". */
export type Td4SlipBreakdown = {
  lines: Td4LineBreakdown[];
  fieldCents: Record<Exclude<Td4LineField, "notReported">, number>;
  grossCents: number;
  notReportedCents: number;
  payeCents: number;
  nisCents: number;
  healthCents: number;
  healthWeeksHigher: number;
  healthWeeksLower: number;
};

/**
 * The same split `sumTd4Payslips` uses with pay item settings, kept per
 * payslip and per line. Summing every slip's breakdown gives the TD4 record
 * (before any opening balance).
 */
export function td4SlipBreakdown(slip: Td4PayslipInput, fieldFor: (label: string, code?: string | null) => Td4LineField): Td4SlipBreakdown {
  const totals = sumTd4Payslips([slip], fieldFor);
  const lines = slip.earnings.map((line) => ({ label: line.label, field: fieldFor(line.label, line.code), cents: toCents(line.amount) }));
  return {
    lines,
    fieldCents: {
      remuneration: totals.remunerationCents,
      commission: totals.commissionCents,
      allowanceIt76: totals.allowanceIt76Cents,
      travelAllowance: totals.travelCents,
      otherAllowance: totals.otherAllowanceCents,
      previousIncome: totals.previousIncomeCents,
    },
    grossCents: totals.grossEarningsCents,
    notReportedCents: lines.filter((line) => line.field === "notReported").reduce((sum, line) => addCents(sum, line.cents), 0),
    payeCents: totals.payeCents,
    nisCents: totals.nisCents,
    healthCents: totals.healthCents,
    healthWeeksHigher: totals.healthWeeksHigher,
    healthWeeksLower: totals.healthWeeksLower,
  };
}
