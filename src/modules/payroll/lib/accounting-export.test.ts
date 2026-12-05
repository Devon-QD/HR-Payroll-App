import { describe, expect, it } from "vitest";

import {
  accountingExportFromForm,
  buildJournalFile,
  buildPayrollJournals,
  classifyEarning,
  DEFAULT_ACCOUNTING_EXPORT,
  formatJournalDate,
  parseAccountingExport,
  validateAccountingExport,
  type AccountingExportSettings,
  type JournalPayslipInput,
} from "@/src/modules/payroll/lib/accounting-export";

function slip(overrides: Partial<JournalPayslipInput> = {}): JournalPayslipInput {
  return {
    currency: "TTD",
    departmentName: "Finance and Administration",
    departmentCode: "FIN",
    grossPay: 10_000,
    netPay: 7_000,
    totalDeductions: 3_000,
    earnings: [
      { label: "Base salary", amount: 9_000 },
      { label: "Travelling Allowance", amount: 1_000 },
    ],
    deductions: [
      { label: "NIS (employee)", amount: 500 },
      { label: "PAYE (income tax)", amount: 1_000 },
      { label: "Health Surcharge", amount: 50 },
      { label: "Manual payment — PSCU Credit Union", amount: 1_450 },
    ],
    employerNis: 1_000,
    ...overrides,
  };
}

const mapped: AccountingExportSettings = {
  ...DEFAULT_ACCOUNTING_EXPORT,
  accounts: {
    ...DEFAULT_ACCOUNTING_EXPORT.accounts,
    allowances: { code: "5010", name: "Allowances" },
  },
  deductionRules: [{ match: "credit union", code: "2150", name: "Credit union payable" }],
};

describe("classifyEarning", () => {
  it("sorts earning lines into accounts by label", () => {
    expect(classifyEarning("Base salary")).toBe("baseSalary");
    expect(classifyEarning("Base salary — Engineer")).toBe("baseSalary");
    expect(classifyEarning("Travelling")).toBe("allowances");
    expect(classifyEarning("Phone Allowance")).toBe("allowances");
    expect(classifyEarning("Overtime")).toBe("otherEarnings");
    expect(classifyEarning("Salary adjustment (reduction)")).toBe("otherEarnings");
    expect(classifyEarning("Expense reimbursement — mileage")).toBe("expenseReimbursements");
  });
});

describe("buildPayrollJournals", () => {
  it("balances and keeps the old default accounts until mapped", () => {
    const [journal] = buildPayrollJournals(DEFAULT_ACCOUNTING_EXPORT, [slip()]);
    expect(journal.balanced).toBe(true);
    expect(journal.totalDebit).toBe(11_000);
    expect(journal.totalCredit).toBe(11_000);
    const byCode = Object.fromEntries(journal.lines.map((line) => [line.accountCode, line]));
    expect(byCode["5000"].debit).toBe(10_000);
    expect(byCode["5050"].debit).toBe(1_000);
    expect(byCode["2100"].credit).toBe(7_000);
    expect(byCode["2110"].credit).toBe(1_000);
    expect(byCode["2120"].credit).toBe(1_500);
    expect(byCode["2130"].credit).toBe(50);
    expect(byCode["2190"].credit).toBe(1_450);
    // Debits come first.
    expect(journal.lines.slice(0, 2).every((line) => line.debit > 0)).toBe(true);
  });

  it("includes Class Z employer NIS (employer-only) on both sides", () => {
    const classZ = slip({ deductions: [{ label: "PAYE (income tax)", amount: 3_000 }], employerNis: 120 });
    const [journal] = buildPayrollJournals(DEFAULT_ACCOUNTING_EXPORT, [classZ]);
    const byCode = Object.fromEntries(journal.lines.map((line) => [line.accountCode, line]));
    expect(byCode["5050"].debit).toBe(120);
    expect(byCode["2120"].credit).toBe(120);
    expect(journal.balanced).toBe(true);
  });

  it("uses mapped accounts and deduction rules", () => {
    const [journal] = buildPayrollJournals(mapped, [slip()]);
    const byCode = Object.fromEntries(journal.lines.map((line) => [line.accountCode, line]));
    expect(byCode["5000"].debit).toBe(9_000);
    expect(byCode["5010"].debit).toBe(1_000);
    expect(byCode["2150"].credit).toBe(1_450);
    expect(byCode["2190"]).toBeUndefined();
    expect(journal.balanced).toBe(true);
  });

  it("splits expenses by department but keeps liabilities whole", () => {
    const settings = { ...mapped, splitByDepartment: true };
    const [journal] = buildPayrollJournals(settings, [
      slip(),
      slip({ departmentName: "Procurement", departmentCode: null }),
      slip({ departmentName: null, departmentCode: null }),
    ]);
    const salaries = journal.lines.filter((line) => line.accountCode === "5000");
    expect(salaries.map((line) => line.costCentre).sort()).toEqual(["FIN", "Procurement", "Unassigned"]);
    expect(journal.lines.filter((line) => line.accountCode === "2100")).toHaveLength(1);
    expect(journal.lines.find((line) => line.accountCode === "2100")?.costCentre).toBe("");
    expect(journal.balanced).toBe(true);
    expect(journal.totalDebit).toBe(33_000);
  });

  it("puts gross pay the lines don't explain into other earnings and sums in cents", () => {
    const [journal] = buildPayrollJournals(DEFAULT_ACCOUNTING_EXPORT, [
      slip({ grossPay: 10_000.1, netPay: 7_000.1, earnings: [{ label: "Base salary", amount: 10_000 }] }),
      slip({ grossPay: 0.2, netPay: 0.2, totalDeductions: 0, earnings: [{ label: "Base salary", amount: 0.2 }], deductions: [], employerNis: 0 }),
    ]);
    expect(journal.balanced).toBe(true);
    expect(journal.lines.find((line) => line.accountCode === "5000")?.debit).toBe(10_000.3);
  });

  it("flags payslips whose gross − deductions ≠ net", () => {
    const [journal] = buildPayrollJournals(DEFAULT_ACCOUNTING_EXPORT, [slip({ netPay: 6_999 })]);
    expect(journal.balanced).toBe(false);
    expect(journal.unbalancedPayslips).toBe(1);
  });

  it("makes one journal per currency", () => {
    const journals = buildPayrollJournals(DEFAULT_ACCOUNTING_EXPORT, [slip(), slip({ currency: "USD" })]);
    expect(journals.map((journal) => journal.currency)).toEqual(["TTD", "USD"]);
  });

  it("turns a negative earning into a credit", () => {
    const [journal] = buildPayrollJournals(mapped, [
      slip({ grossPay: 8_000, netPay: 5_000, earnings: [{ label: "Base salary", amount: 9_000 }, { label: "Overtime", amount: -1_000 }] }),
    ]);
    // Overtime (other earnings) and base salary share 5000 by default; the reduction nets off.
    expect(journal.lines.find((line) => line.accountCode === "5000")?.debit).toBe(8_000);
    expect(journal.balanced).toBe(true);
  });
});

describe("files", () => {
  const journals = buildPayrollJournals({ ...mapped, splitByDepartment: true }, [slip()]);
  const base = { settings: { ...mapped, splitByDepartment: true }, journals, journalNumber: "PAY-2026-11", date: "2026-11-30", narration: "Payroll November 2026" };

  it("writes the plain CSV with a header and one row per line", () => {
    const csv = buildJournalFile({ ...base, format: "generic" });
    const rows = csv.trim().split("\n");
    expect(rows[0]).toBe('"Journal number","Date","Account code","Account name","Cost centre","Debit","Credit","Currency","Memo"');
    expect(rows).toHaveLength(journals[0].lines.length + 1);
    expect(rows[1]).toContain('"PAY-2026-11","30/11/2026"');
  });

  it("writes QuickBooks Online columns with account names and classes", () => {
    const csv = buildJournalFile({ ...base, format: "quickbooks" });
    expect(csv.split("\n")[0]).toBe('"Journal No","Journal Date","Account","Debits","Credits","Description","Name","Location","Class"');
    expect(csv).toContain('"Salary expense","9000.00",""');
    expect(csv).toContain('"FIN"');
  });

  it("writes Xero amounts signed (credits negative) with the tax rate", () => {
    const csv = buildJournalFile({ ...base, format: "xero" });
    const rows = csv.trim().split("\n");
    expect(rows[0]).toBe('"*Narration","*Date","Description","*AccountCode","*TaxRate","*Amount","TrackingName1","TrackingOption1"');
    const amounts = rows.slice(1).map((row) => Number(row.split(",")[5].replaceAll('"', "")));
    expect(amounts.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 2);
    expect(csv).toContain('"2100","Tax Exempt","-7000.00"');
    expect(csv).toContain('"Department","FIN"');
  });

  it("formats dates", () => {
    expect(formatJournalDate("2026-11-30", "dd/MM/yyyy")).toBe("30/11/2026");
    expect(formatJournalDate("2026-11-30", "MM/dd/yyyy")).toBe("11/30/2026");
    expect(formatJournalDate("2026-11-30", "yyyy-MM-dd")).toBe("2026-11-30");
  });
});

describe("settings", () => {
  it("falls back to defaults for anything missing or odd", () => {
    const parsed = parseAccountingExport({ accounts: { paye: { code: "2111", name: "BIR PAYE" } }, dateFormat: "nonsense", journalPrefix: "P@Y!" });
    expect(parsed.accounts.paye).toEqual({ code: "2111", name: "BIR PAYE" });
    expect(parsed.accounts.netPay).toEqual(DEFAULT_ACCOUNTING_EXPORT.accounts.netPay);
    expect(parsed.dateFormat).toBe("dd/MM/yyyy");
    expect(parsed.journalPrefix).toBe("PY");
    expect(parseAccountingExport(null)).toEqual(DEFAULT_ACCOUNTING_EXPORT);
  });

  it("reads the form, drops empty rules and requires code and name", () => {
    const entries: Record<string, string> = { splitByDepartment: "on", journalPrefix: "GL", dateFormat: "yyyy-MM-dd", xeroTaxRate: "No VAT" };
    for (const [key, ref] of Object.entries(DEFAULT_ACCOUNTING_EXPORT.accounts)) {
      entries[`${key}.code`] = ref.code;
      entries[`${key}.name`] = ref.name;
    }
    entries["rule.0.match"] = "Loan";
    entries["rule.0.code"] = "2160";
    entries["rule.0.name"] = "Staff loans";
    entries["rule.1.match"] = "Union";
    entries["rule.1.code"] = "2170";
    entries["netPay.name"] = "";
    const settings = accountingExportFromForm(entries);
    expect(settings.splitByDepartment).toBe(true);
    expect(settings.deductionRules).toHaveLength(2);
    // A blank name on its own falls back to the default only when both are blank.
    expect(settings.accounts.netPay).toEqual({ code: "2100", name: "" });
    const errors = validateAccountingExport(settings);
    expect(errors["netPay.name"]).toBeTruthy();
    expect(errors["rule.1.name"]).toBeTruthy();
    expect(errors["rule.0.name"]).toBeUndefined();
  });
});
