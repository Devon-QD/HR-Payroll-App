/**
 * A bank account change entered by payroll (typed on the setup page, brought
 * in from a file, or an account being removed). It waits in Bank changes until
 * another payroll person approves it (owner, 25 Dec 2026). Client-safe.
 */

export type PayrollBankChangeAccount = {
  financialInstitutionId: string | null;
  bankName: string;
  branchName: string | null;
  branchCode: string | null;
  routingNumber: string | null;
  /** Encrypted (`v1:`) in storage; never shown. */
  accountNumber: string;
  accountNumberLastFour: string;
  accountName: string | null;
  accountType: "SAVINGS" | "CHEQUING" | "CURRENT" | "CREDIT_UNION_SHARES" | "OTHER";
  settlementMethod: "ACH" | "MANUAL";
  amount: number | null;
  percentage: number | null;
  isPrimary: boolean;
  /** ISO dates, when the import file gave them. */
  effectiveFrom: string | null;
  effectiveTo: string | null;
};

export type PayrollBankChange = {
  version: 4;
  source: "SETUP" | "IMPORT" | "REMOVE";
  /** Every account after the change; empty when the last one is removed. */
  accounts: PayrollBankChangeAccount[];
  /** Ids of the accounts on file when it was entered. */
  basedOn: string[];
  /** Payment method to set on approval; null leaves it. */
  paymentMethod: "BANK_TRANSFER" | "CHEQUE" | "CASH" | null;
};

export function isPayrollBankChange(changes: unknown): changes is PayrollBankChange {
  return Boolean(changes && typeof changes === "object" && (changes as { version?: unknown }).version === 4);
}

type Share = { isPrimary: boolean; amount: number | null; percentage: number | null };

export function payrollShareLabel(account: Share): string {
  if (account.isPrimary) return "rest of pay";
  if (account.percentage != null && account.percentage > 0) return `${account.percentage}% of pay`;
  return `${(account.amount ?? 0).toFixed(2)} each pay`;
}

export function payrollAccountLabel(account: Share & { bankName: string; accountNumberLastFour: string; settlementMethod?: string }): string {
  const number = account.settlementMethod === "MANUAL" ? "paid outside the bank file" : `••••${account.accountNumberLastFour}`;
  return `${account.bankName} ${number} (${payrollShareLabel(account)})`;
}

/** "First Citizens ••••6789 (rest of pay)", or that no account is left. */
export function payrollBankChangeSummary(change: Pick<PayrollBankChange, "accounts">): string {
  return change.accounts.length ? change.accounts.map(payrollAccountLabel).join(", ") : "no bank account";
}

/** Approving replaces every account, so it must still be based on what is on file. */
export function bankChangeIsStale(change: Pick<PayrollBankChange, "basedOn">, onFileIds: readonly string[]): boolean {
  return change.basedOn.length !== onFileIds.length || change.basedOn.some((id) => !onFileIds.includes(id));
}

/** The accounts left after taking one away, or why it can't be taken away. */
export function accountsAfterRemoval<T extends { id: string; isPrimary: boolean }>(
  onFile: readonly T[],
  accountId: string,
): { ok: true; accounts: T[] } | { ok: false; message: string } {
  const accounts = onFile.filter((row) => row.id !== accountId);
  if (accounts.length > 0 && !accounts.some((row) => row.isPrimary)) {
    return { ok: false, message: "This is the main account. Choose another main account on the form above first, then remove this one." };
  }
  return { ok: true, accounts };
}
