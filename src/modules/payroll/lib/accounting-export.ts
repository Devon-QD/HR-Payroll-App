/**
 * Payroll journal for the accounting system: posted payslips turned into a
 * balanced double-entry journal using the organisation's own chart of
 * accounts, optionally split by department (cost centre), and written in the
 * import layout of QuickBooks Online, Xero or a plain CSV.
 *
 * Client-safe (no Prisma). Amounts are summed in cents.
 */

import { deductionCode, earningCode } from "@/src/modules/payroll/lib/pay-line-codes";
import { toCsv } from "@/src/modules/payroll/lib/csv";
import { fromCents, toCents } from "@/src/modules/payroll/lib/money";

export const ACCOUNTING_EXPORT_SETTING_CODE = "payroll.accounting_export";

export const JOURNAL_ACCOUNT_KEYS = [
  "baseSalary",
  "allowances",
  "otherEarnings",
  "expenseReimbursements",
  "employerNis",
  "netPay",
  "paye",
  "nis",
  "healthSurcharge",
  "otherDeductions",
] as const;
export type JournalAccountKey = (typeof JOURNAL_ACCOUNT_KEYS)[number];

export type AccountRef = { code: string; name: string };

/** What each account is for, shown on the settings page. */
export const JOURNAL_ACCOUNT_INFO: Record<JournalAccountKey, { label: string; side: "debit" | "credit"; hint: string; expense: boolean }> = {
  baseSalary: { label: "Salaries", side: "debit", hint: "Base salary lines.", expense: true },
  allowances: { label: "Allowances", side: "debit", hint: "Travelling, phone and other allowances.", expense: true },
  otherEarnings: { label: "Other earnings", side: "debit", hint: "Overtime, bonuses, adjustments and anything else in gross pay.", expense: true },
  expenseReimbursements: { label: "Expense reimbursements", side: "debit", hint: "Approved expense claims paid through payroll.", expense: true },
  employerNis: { label: "Employer NIS", side: "debit", hint: "Employer NIS, including Class Z.", expense: true },
  netPay: { label: "Net pay", side: "credit", hint: "Owed to employees (or the bank / payroll clearing account).", expense: false },
  paye: { label: "PAYE", side: "credit", hint: "Income tax withheld, owed to the BIR.", expense: false },
  nis: { label: "NIS", side: "credit", hint: "Employee and employer NIS, owed to NIBTT.", expense: false },
  healthSurcharge: { label: "Health Surcharge", side: "credit", hint: "Withheld, owed to the BIR.", expense: false },
  otherDeductions: { label: "Other deductions", side: "credit", hint: "Credit union, loans, recoveries and other deductions not matched by a rule below.", expense: false },
};

/** Same codes the per-run GL CSV always used, so nothing changes until mapped. */
export const DEFAULT_JOURNAL_ACCOUNTS: Record<JournalAccountKey, AccountRef> = {
  baseSalary: { code: "5000", name: "Salary expense" },
  allowances: { code: "5000", name: "Salary expense" },
  otherEarnings: { code: "5000", name: "Salary expense" },
  expenseReimbursements: { code: "5000", name: "Salary expense" },
  employerNis: { code: "5050", name: "Employer NIS expense" },
  netPay: { code: "2100", name: "Net payroll payable" },
  paye: { code: "2110", name: "PAYE payable" },
  nis: { code: "2120", name: "NIS payable" },
  healthSurcharge: { code: "2130", name: "Health surcharge payable" },
  otherDeductions: { code: "2190", name: "Other payroll deductions payable" },
};

export const JOURNAL_DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"] as const;
export type JournalDateFormat = (typeof JOURNAL_DATE_FORMATS)[number];

export const MAX_DEDUCTION_RULES = 8;

export type DeductionRule = { match: string; code: string; name: string };

export type AccountingExportSettings = {
  accounts: Record<JournalAccountKey, AccountRef>;
  /** Deduction lines whose label contains `match` go to their own account. */
  deductionRules: DeductionRule[];
  /** Expense lines carry the department's code (or name) as cost centre / class / tracking. */
  splitByDepartment: boolean;
  journalPrefix: string;
  dateFormat: JournalDateFormat;
  /** Xero needs a tax rate name on every line. */
  xeroTaxRate: string;
};

export const DEFAULT_ACCOUNTING_EXPORT: AccountingExportSettings = {
  accounts: DEFAULT_JOURNAL_ACCOUNTS,
  deductionRules: [],
  splitByDepartment: false,
  journalPrefix: "PAY",
  dateFormat: "dd/MM/yyyy",
  xeroTaxRate: "Tax Exempt",
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function account(value: unknown, fallback: AccountRef): AccountRef {
  if (!value || typeof value !== "object") return { ...fallback };
  const v = value as Record<string, unknown>;
  const code = text(v.code, 40);
  const name = text(v.name, 120);
  return code || name ? { code, name } : { ...fallback };
}

/** Stored JSON → settings, falling back to defaults field by field. */
export function parseAccountingExport(value: unknown): AccountingExportSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_ACCOUNTING_EXPORT, accounts: { ...DEFAULT_JOURNAL_ACCOUNTS } };
  }
  const v = value as Record<string, unknown>;
  const storedAccounts = (v.accounts && typeof v.accounts === "object" ? v.accounts : {}) as Record<string, unknown>;
  const accounts = Object.fromEntries(
    JOURNAL_ACCOUNT_KEYS.map((key) => [key, account(storedAccounts[key], DEFAULT_JOURNAL_ACCOUNTS[key])]),
  ) as Record<JournalAccountKey, AccountRef>;
  const deductionRules = (Array.isArray(v.deductionRules) ? v.deductionRules : [])
    .map((rule) => {
      const r = (rule ?? {}) as Record<string, unknown>;
      return { match: text(r.match, 60), code: text(r.code, 40), name: text(r.name, 120) };
    })
    .filter((rule) => rule.match && (rule.code || rule.name))
    .slice(0, MAX_DEDUCTION_RULES);
  const dateFormat = JOURNAL_DATE_FORMATS.includes(v.dateFormat as JournalDateFormat) ? (v.dateFormat as JournalDateFormat) : DEFAULT_ACCOUNTING_EXPORT.dateFormat;
  return {
    accounts,
    deductionRules,
    splitByDepartment: v.splitByDepartment === true || v.splitByDepartment === "on" || v.splitByDepartment === "true",
    journalPrefix: text(v.journalPrefix, 12).replace(/[^A-Za-z0-9-]/g, "") || DEFAULT_ACCOUNTING_EXPORT.journalPrefix,
    dateFormat,
    xeroTaxRate: text(v.xeroTaxRate, 60) || DEFAULT_ACCOUNTING_EXPORT.xeroTaxRate,
  };
}

/** Flat form fields (accounts.baseSalary.code, rule.0.match, …) → stored shape. */
export function accountingExportFromForm(entries: Record<string, unknown>): AccountingExportSettings {
  const accounts: Record<string, AccountRef> = {};
  for (const key of JOURNAL_ACCOUNT_KEYS) {
    accounts[key] = { code: text(entries[`${key}.code`], 40), name: text(entries[`${key}.name`], 120) };
  }
  const deductionRules: DeductionRule[] = [];
  for (let i = 0; i < MAX_DEDUCTION_RULES; i += 1) {
    deductionRules.push({ match: text(entries[`rule.${i}.match`], 60), code: text(entries[`rule.${i}.code`], 40), name: text(entries[`rule.${i}.name`], 120) });
  }
  return parseAccountingExport({
    accounts,
    deductionRules,
    splitByDepartment: entries.splitByDepartment,
    journalPrefix: entries.journalPrefix,
    dateFormat: entries.dateFormat,
    xeroTaxRate: entries.xeroTaxRate,
  });
}

export type AccountingExportFieldErrors = Record<string, string>;

export function validateAccountingExport(settings: AccountingExportSettings): AccountingExportFieldErrors {
  const errors: AccountingExportFieldErrors = {};
  for (const key of JOURNAL_ACCOUNT_KEYS) {
    const ref = settings.accounts[key];
    if (!ref.code) errors[`${key}.code`] = "Enter the account code.";
    if (!ref.name) errors[`${key}.name`] = "Enter the account name.";
  }
  settings.deductionRules.forEach((rule, index) => {
    if (!rule.code) errors[`rule.${index}.code`] = "Enter the account code.";
    if (!rule.name) errors[`rule.${index}.name`] = "Enter the account name.";
  });
  return errors;
}

// ---------------------------------------------------------------------------
// Journal

export type JournalPayslipInput = {
  currency: string;
  departmentName: string | null;
  departmentCode: string | null;
  grossPay: number;
  netPay: number;
  totalDeductions: number;
  earnings: Array<{ label: string; amount: number; code?: string | null }>;
  deductions: Array<{ label: string; amount: number; code?: string | null }>;
  /** Employer NIS for the slip, including Class Z. */
  employerNis: number;
};

export type JournalLine = {
  accountCode: string;
  accountName: string;
  costCentre: string;
  debit: number;
  credit: number;
  memo: string;
};

export type PayrollJournal = {
  currency: string;
  payslipCount: number;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
  /** Payslips whose gross − deductions ≠ net (should be none). */
  unbalancedPayslips: number;
};

export type EarningKind = "baseSalary" | "allowances" | "otherEarnings" | "expenseReimbursements";

/**
 * Which expense account an earning line belongs to, from its code
 * (pay-line-codes.ts). Older payslips without codes are read by label, as
 * before. Lines whose code doesn't say (other or recurring pay items) keep
 * the label hint for allowances.
 */
export function classifyEarning(line: string | { label: string; code?: string | null }): EarningKind {
  const input = typeof line === "string" ? { label: line } : line;
  const code = earningCode(input);
  // Unpaid leave before tax lowers the salary cost.
  if (code === "BASE_SALARY" || code === "UNPAID_LEAVE") return "baseSalary";
  if (code === "EXPENSE_REIMBURSEMENT") return "expenseReimbursements";
  if (code === "ALLOWANCE") return "allowances";
  if ((code === "OTHER_EARNING" || code === "RECURRING_EARNING") && /allowance|travel|phone|telephone|transport|housing|uniform/i.test(input.label)) {
    return "allowances";
  }
  return "otherEarnings";
}

type DeductionTarget = { key: JournalAccountKey } | { rule: DeductionRule };

function classifyDeduction(line: { label: string; code?: string | null }, rules: DeductionRule[]): DeductionTarget {
  const code = deductionCode(line);
  if (code === "PAYE") return { key: "paye" };
  if (code === "NIS_EMPLOYEE") return { key: "nis" };
  if (code === "HEALTH_SURCHARGE") return { key: "healthSurcharge" };
  const lower = line.label.toLowerCase();
  const rule = rules.find((r) => lower.includes(r.match.toLowerCase()));
  return rule ? { rule } : { key: "otherDeductions" };
}

const MEMO: Record<JournalAccountKey, string> = {
  baseSalary: "Salaries",
  allowances: "Allowances",
  otherEarnings: "Other earnings",
  expenseReimbursements: "Expense reimbursements",
  employerNis: "Employer NIS",
  netPay: "Net pay due to employees",
  paye: "PAYE withheld",
  nis: "Employee and employer NIS",
  healthSurcharge: "Health Surcharge withheld",
  otherDeductions: "Other deductions",
};

type Bucket = { code: string; name: string; costCentre: string; cents: number; memos: Set<string>; debitSide: boolean };

/** One balanced journal per currency. Debit lines first, then credits, each by account code. */
export function buildPayrollJournals(settings: AccountingExportSettings, slips: JournalPayslipInput[]): PayrollJournal[] {
  const currencies = [...new Set(slips.map((slip) => slip.currency))].sort();
  return currencies.map((currency) => {
    const inCurrency = slips.filter((slip) => slip.currency === currency);
    const buckets = new Map<string, Bucket>();
    let unbalancedPayslips = 0;

    // Positive cents = debit, negative = credit.
    const post = (ref: AccountRef, costCentre: string, cents: number, memo: string, debitSide: boolean) => {
      if (cents === 0) return;
      const id = `${ref.code}\u0000${ref.name}\u0000${costCentre}`;
      const bucket = buckets.get(id) ?? { code: ref.code, name: ref.name, costCentre, cents: 0, memos: new Set<string>(), debitSide };
      bucket.cents += cents;
      bucket.memos.add(memo);
      buckets.set(id, bucket);
    };

    for (const slip of inCurrency) {
      const costCentre = settings.splitByDepartment ? slip.departmentCode?.trim() || slip.departmentName?.trim() || "Unassigned" : "";
      const grossCents = toCents(slip.grossPay);
      let earningCents = 0;
      for (const line of slip.earnings) {
        const cents = toCents(line.amount);
        earningCents += cents;
        const kind = classifyEarning(line);
        post(settings.accounts[kind], costCentre, cents, MEMO[kind], true);
      }
      // Gross pay is authoritative; anything the lines don't explain is "other".
      post(settings.accounts.otherEarnings, costCentre, grossCents - earningCents, MEMO.otherEarnings, true);

      const employerCents = toCents(slip.employerNis);
      post(settings.accounts.employerNis, costCentre, employerCents, MEMO.employerNis, true);
      post(settings.accounts.nis, "", -employerCents, MEMO.nis, false);

      const deductionCents = toCents(slip.totalDeductions);
      let lineDeductionCents = 0;
      for (const line of slip.deductions) {
        const cents = toCents(line.amount);
        lineDeductionCents += cents;
        const target = classifyDeduction(line, settings.deductionRules);
        if ("key" in target) post(settings.accounts[target.key], "", -cents, MEMO[target.key], false);
        else post({ code: target.rule.code, name: target.rule.name }, "", -cents, target.rule.match, false);
      }
      post(settings.accounts.otherDeductions, "", -(deductionCents - lineDeductionCents), MEMO.otherDeductions, false);

      const netCents = toCents(slip.netPay);
      post(settings.accounts.netPay, "", -netCents, MEMO.netPay, false);
      if (grossCents - deductionCents !== netCents) unbalancedPayslips += 1;
    }

    const lines: JournalLine[] = [...buckets.values()]
      .filter((bucket) => bucket.cents !== 0)
      .map((bucket) => ({
        accountCode: bucket.code,
        accountName: bucket.name,
        costCentre: bucket.costCentre,
        debit: bucket.cents > 0 ? fromCents(bucket.cents) : 0,
        credit: bucket.cents < 0 ? fromCents(-bucket.cents) : 0,
        memo: [...bucket.memos].join("; "),
      }))
      .sort((a, b) => {
        const sideA = a.debit > 0 ? 0 : 1;
        const sideB = b.debit > 0 ? 0 : 1;
        return sideA - sideB || a.accountCode.localeCompare(b.accountCode, undefined, { numeric: true }) || a.costCentre.localeCompare(b.costCentre);
      });
    const debitCents = lines.reduce((sum, line) => sum + toCents(line.debit), 0);
    const creditCents = lines.reduce((sum, line) => sum + toCents(line.credit), 0);
    return {
      currency,
      payslipCount: inCurrency.length,
      lines,
      totalDebit: fromCents(debitCents),
      totalCredit: fromCents(creditCents),
      balanced: debitCents === creditCents && unbalancedPayslips === 0,
      unbalancedPayslips,
    };
  });
}

// ---------------------------------------------------------------------------
// Files

export const JOURNAL_FILE_FORMATS = ["generic", "quickbooks", "xero"] as const;
export type JournalFileFormat = (typeof JOURNAL_FILE_FORMATS)[number];

export const JOURNAL_FILE_FORMAT_LABEL: Record<JournalFileFormat, string> = {
  generic: "CSV (any accounting system)",
  quickbooks: "QuickBooks Online journal import",
  xero: "Xero manual journal import",
};

export function parseJournalFileFormat(value: string | null | undefined): JournalFileFormat {
  return JOURNAL_FILE_FORMATS.includes(value as JournalFileFormat) ? (value as JournalFileFormat) : "generic";
}

/** `YYYY-MM-DD` in the chosen layout. */
export function formatJournalDate(isoDate: string, format: JournalDateFormat): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  if (format === "MM/dd/yyyy") return `${month}/${day}/${year}`;
  if (format === "yyyy-MM-dd") return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`;
}

function money(value: number) {
  return value > 0 ? value.toFixed(2) : "";
}

export function buildJournalFile(input: {
  format: JournalFileFormat;
  settings: AccountingExportSettings;
  journals: PayrollJournal[];
  journalNumber: string;
  /** YYYY-MM-DD */
  date: string;
  narration: string;
}): string {
  const date = formatJournalDate(input.date, input.settings.dateFormat);
  const numberFor = (journal: PayrollJournal) => (input.journals.length > 1 ? `${input.journalNumber}-${journal.currency}` : input.journalNumber);

  if (input.format === "quickbooks") {
    const rows: Array<Array<string | number>> = [["Journal No", "Journal Date", "Account", "Debits", "Credits", "Description", "Name", "Location", "Class"]];
    for (const journal of input.journals) {
      for (const line of journal.lines) {
        rows.push([numberFor(journal), date, line.accountName, money(line.debit), money(line.credit), `${input.narration} — ${line.memo}`, "", "", line.costCentre]);
      }
    }
    return toCsv(rows);
  }

  if (input.format === "xero") {
    const rows: Array<Array<string | number>> = [["*Narration", "*Date", "Description", "*AccountCode", "*TaxRate", "*Amount", "TrackingName1", "TrackingOption1"]];
    for (const journal of input.journals) {
      const narration = input.journals.length > 1 ? `${input.narration} (${journal.currency})` : input.narration;
      for (const line of journal.lines) {
        const amount = line.debit > 0 ? line.debit.toFixed(2) : (-line.credit).toFixed(2);
        rows.push([narration, date, line.memo, line.accountCode, input.settings.xeroTaxRate, amount, line.costCentre ? "Department" : "", line.costCentre]);
      }
    }
    return toCsv(rows);
  }

  const rows: Array<Array<string | number>> = [["Journal number", "Date", "Account code", "Account name", "Cost centre", "Debit", "Credit", "Currency", "Memo"]];
  for (const journal of input.journals) {
    for (const line of journal.lines) {
      rows.push([numberFor(journal), date, line.accountCode, line.accountName, line.costCentre, money(line.debit), money(line.credit), journal.currency, line.memo]);
    }
  }
  return toCsv(rows);
}
