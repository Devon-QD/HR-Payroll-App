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
};

/** One posted payslip, reduced to what the TD4 needs. */
export type Td4PayslipInput = {
  grossPay: number;
  allowancesTotal: number;
  paye: number;
  nisEmployee: number;
  earnings: Array<{ label: string; amount: number }>;
  health: { tier: "HIGHER" | "LOWER" | "EXEMPT"; weeksInPeriod: number; periodAmount: number } | null;
};

export const EXPENSE_REIMBURSEMENT_PREFIX = "expense reimbursement";

function isExpenseLine(label: string) {
  return label.trim().toLowerCase().startsWith(EXPENSE_REIMBURSEMENT_PREFIX);
}

function isTravelLine(label: string) {
  return /travel/i.test(label);
}

export type Td4Totals = {
  grossEarningsCents: number;
  remunerationCents: number;
  travelCents: number;
  otherAllowanceCents: number;
  payeCents: number;
  nisCents: number;
  healthCents: number;
  healthWeeksHigher: number;
  healthWeeksLower: number;
};

/**
 * Sum one employee's posted payslips for the year. Expense reimbursements
 * are not income and are left out; travel lines go to Travel Allowance,
 * other allowances to Other Allowance, the rest is Remuneration.
 */
export function sumTd4Payslips(slips: Td4PayslipInput[]): Td4Totals {
  const totals: Td4Totals = {
    grossEarningsCents: 0,
    remunerationCents: 0,
    travelCents: 0,
    otherAllowanceCents: 0,
    payeCents: 0,
    nisCents: 0,
    healthCents: 0,
    healthWeeksHigher: 0,
    healthWeeksLower: 0,
  };
  for (const slip of slips) {
    const expenseCents = slip.earnings.filter((line) => isExpenseLine(line.label)).reduce((sum, line) => addCents(sum, toCents(line.amount)), 0);
    const travelCents = slip.earnings.filter((line) => !isExpenseLine(line.label) && isTravelLine(line.label)).reduce((sum, line) => addCents(sum, toCents(line.amount)), 0);
    const grossCents = Math.max(0, toCents(slip.grossPay) - expenseCents);
    const otherCents = Math.max(0, Math.min(grossCents - travelCents, toCents(slip.allowancesTotal) - travelCents));
    totals.grossEarningsCents += grossCents;
    totals.travelCents += travelCents;
    totals.otherAllowanceCents += otherCents;
    totals.remunerationCents += Math.max(0, grossCents - travelCents - otherCents);
    totals.payeCents += toCents(slip.paye);
    totals.nisCents += toCents(slip.nisEmployee);
    if (slip.health && slip.health.tier !== "EXEMPT" && slip.health.periodAmount > 0) {
      totals.healthCents += toCents(slip.health.periodAmount);
      if (slip.health.tier === "HIGHER") totals.healthWeeksHigher += slip.health.weeksInPeriod;
      else totals.healthWeeksLower += slip.health.weeksInPeriod;
    }
  }
  return totals;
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

/** Weeks employed in the income year (Mondays while employed), 0–52. */
export function weeksEmployedInYear(year: number, hireDate: Date | null, terminationDate: Date | null): number {
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const start = hireDate && hireDate > yearStart ? hireDate : yearStart;
  const end = terminationDate && terminationDate < yearEnd ? terminationDate : yearEnd;
  if (end < start) return 0;
  return Math.min(52, mondaysBetween(start, end));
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

export type Td4Issue = { employeeId: string | null; employeeName: string; message: string };

/** Problems that would make e-Tax reject the file, per record and for the employer. */
export function checkTd4Records(input: {
  employerBirNumber: string;
  employerPayeNumber: string;
  records: Td4Record[];
}): Td4Issue[] {
  const issues: Td4Issue[] = [];
  if (!isValidBirNumber(input.employerBirNumber)) {
    issues.push({ employeeId: null, employeeName: "Employer", message: "Employer BIR number is missing or not ten digits (Settings → Payroll → Employer filing details)." });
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
  }
  return issues;
}

export function centsToAmount(cents: number) {
  return fromCents(cents);
}
