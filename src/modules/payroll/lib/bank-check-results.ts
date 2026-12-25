/** Plain words for the bank payment pages: what kind of file, and what the checks found. */

const BANK_FILE_KIND: Record<string, string> = {
  MANUAL_REGISTER: "Payment list, entered by hand",
  GENERIC_CSV: "Spreadsheet file (CSV)",
  FIRST_CITIZENS_MANUAL_WORKSHEET: "First Citizens worksheet, entered by hand",
  FIRST_CITIZENS_IMPORT: "First Citizens salary file",
};

export function bankFileKindLabel(adapterKind: string): string {
  return BANK_FILE_KIND[adapterKind] ?? "Other";
}

/** Shown beside a format whose layout the bank hasn't confirmed. */
export const BANK_FORMAT_UNCONFIRMED = "Not confirmed with the bank";

export type BankCheckResults = {
  figures: { label: string; value: string }[];
  problems: string[];
  notes: string[];
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function messageOf(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (!isObject(value) || typeof value.message !== "string") return null;
  const fix = typeof value.recommendedCorrection === "string" ? ` ${value.recommendedCorrection}` : "";
  return `${value.message}${fix}`.trim() || null;
}

/**
 * The checks saved with a payment batch, as a short list. Both kinds are read:
 * the checks made when the batch is prepared, and those made when the salary
 * file is. Only counts, totals and messages come out, never account numbers.
 */
export function describeBankChecks(summary: unknown, money: (amount: number) => string): BankCheckResults | null {
  if (!isObject(summary)) return null;
  const figures: BankCheckResults["figures"] = [];
  const count = (key: string, label: string, onlyIfAny = false) => {
    const value = summary[key];
    if (typeof value === "number" && !(onlyIfAny && value === 0)) figures.push({ label, value: String(value) });
  };
  const amount = (key: string, label: string, onlyIfAny = false) => {
    const value = summary[key];
    if (typeof value === "number" && !(onlyIfAny && value === 0)) figures.push({ label, value: money(value) });
  };

  count("employeeCount", "People");
  count("paymentEntryCount", "Payments");
  count("validCount", "Payments ready");
  amount("payrollNetTotal", "Net pay on the pay run");
  amount("achBatchTotal", "Total of these payments");
  amount("totalAmount", "Total of these payments");
  amount("difference", "Difference", true);
  count("excludedEmployeeCount", "Left out", true);
  count("excludedCount", "Left out", true);
  count("missingBankingCount", "Bank details missing", true);
  count("unverifiedCount", "Bank details not checked", true);
  count("duplicateEntryCount", "Paid twice", true);
  count("invalidAllocationCount", "Split payments that don't add up", true);
  count("invalidBankOrAccountTypeCount", "Bank or account type not accepted", true);

  const problems = new Set<string>();
  const notes = new Set<string>();
  const add = (value: unknown, to: Set<string>) => {
    const message = messageOf(value);
    if (message) to.add(message);
  };
  for (const issue of list(summary.issues)) add(issue, problems);
  for (const issue of list(summary.blockingErrors)) add(issue, problems);
  for (const row of list(summary.rows)) {
    if (!isObject(row)) continue;
    for (const issue of list(row.issues)) add(issue, isObject(issue) && issue.severity === "warning" ? notes : problems);
  }
  for (const note of list(summary.advisoryNotes)) add(note, notes);

  if (figures.length === 0 && problems.size === 0 && notes.size === 0) return null;
  return { figures, problems: [...problems], notes: [...notes] };
}
