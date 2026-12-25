/**
 * Pure check: would saving this payroll profile change where pay goes?
 * A real change needs a fresh code and a second payroll person's approval,
 * so what the form fills in by itself must not count as one: it shows the
 * saved number in full, and supplies the bank, routing number, name and
 * account type when an older record has them blank.
 */

import { isManualAccountPlaceholder, normalizeAchAccountType } from "@/src/modules/payroll/lib/ach-employee-fields";
import { isMaskedAccountDisplay } from "@/src/modules/payroll/lib/bank-account-crypto";

export type ExistingBankDestination = {
  financialInstitutionId: string | null;
  bankName: string;
  /** Other names the bank goes by, when no institution is linked. */
  bankAliases?: readonly string[];
  routingNumber: string | null;
  /** The number as the form shows it (full, or masked when unreadable). */
  accountNumber?: string | null;
  accountNumberLastFour: string | null;
  accountHolderName: string | null;
  accountType: string | null;
  settlementMethod: string | null;
  isPrimary: boolean;
  sortOrder: number;
  /** Active allocation on this account, when any. */
  fixedAmount: number | null;
  percentage: number | null;
};

export type SubmittedBankDestination = {
  financialInstitutionId: string | null;
  bankName: string;
  routingNumber: string | null;
  accountNumber: string;
  accountName: string | null;
  accountType: string | null;
  settlementMethod: string | null;
  isPrimary: boolean;
  amount: number | null;
  percentage: number | null;
};

function norm(value: string | null | undefined): string {
  return value?.trim().toUpperCase() ?? "";
}

function sameNumber(a: number | null, b: number | null): boolean {
  if (a == null || b == null) {
    return (a ?? 0) === (b ?? 0);
  }
  return Math.abs(a - b) < 0.00005;
}

function sameAccountNumber(
  submitted: string,
  existing: ExistingBankDestination,
): boolean {
  if (isMaskedAccountDisplay(submitted)) {
    const lastFour = submitted.replace(/\D/g, "").slice(-4);
    return lastFour === (existing.accountNumberLastFour ?? "");
  }

  if (isManualAccountPlaceholder(submitted)) {
    return norm(existing.settlementMethod) === "MANUAL";
  }

  const digits = (value: string) => value.replace(/[\s-]/g, "").toUpperCase();
  return Boolean(existing.accountNumber) && !isMaskedAccountDisplay(existing.accountNumber) && digits(submitted) === digits(existing.accountNumber!);
}

/** The form shows any type it doesn't list as Savings. */
function formAccountType(value: string | null): string {
  return normalizeAchAccountType(value) ?? "SAVINGS";
}

function sameBank(account: SubmittedBankDestination, current: ExistingBankDestination): boolean {
  if (current.financialInstitutionId) return account.financialInstitutionId === current.financialInstitutionId;
  return [current.bankName, ...(current.bankAliases ?? [])].some((name) => norm(name) === norm(account.bankName));
}

/** Blank on file and filled in by the form: not a change of destination. */
function sameOrFilled(submitted: string | null, current: string | null): boolean {
  return norm(current) === "" || norm(submitted) === norm(current);
}

export function bankSetupChanged(input: {
  existing: readonly ExistingBankDestination[];
  /** Null / empty when the save clears bank destinations. */
  submitted: readonly SubmittedBankDestination[] | null;
}): boolean {
  const submitted = input.submitted ?? [];
  const existing = [...input.existing].sort((a, b) => a.sortOrder - b.sortOrder);

  if (submitted.length !== existing.length) {
    return true;
  }

  return submitted.some((account, index) => {
    const current = existing[index]!;
    return (
      !sameBank(account, current) ||
      !sameOrFilled(account.routingNumber, current.routingNumber) ||
      !sameOrFilled(account.accountName, current.accountHolderName) ||
      formAccountType(account.accountType) !== formAccountType(current.accountType) ||
      norm(account.settlementMethod ?? "ACH") !==
        norm(current.settlementMethod ?? "ACH") ||
      account.isPrimary !== current.isPrimary ||
      !sameAccountNumber(account.accountNumber, current) ||
      (!account.isPrimary &&
        (!sameNumber(account.amount, current.fixedAmount) ||
          !sameNumber(account.percentage, current.percentage)))
    );
  });
}

export type BankDetailFill = {
  index: number;
  data: { financialInstitutionId?: string; routingNumber?: string; accountHolderName?: string; accountType?: "SAVINGS" | "CHEQUING" };
};

/** Blanks the form filled in on accounts that aren't changing (existing in sort order). */
export function bankDetailFills(existing: readonly ExistingBankDestination[], submitted: readonly SubmittedBankDestination[]): BankDetailFill[] {
  return existing.flatMap((current, index) => {
    const account = submitted[index];
    if (!account) return [];
    const data: BankDetailFill["data"] = {};
    if (!current.financialInstitutionId && account.financialInstitutionId) data.financialInstitutionId = account.financialInstitutionId;
    if (norm(current.settlementMethod) !== "MANUAL") {
      if (!norm(current.routingNumber) && norm(account.routingNumber)) data.routingNumber = account.routingNumber!.trim();
      if (!normalizeAchAccountType(current.accountType)) data.accountType = normalizeAchAccountType(account.accountType) ?? "SAVINGS";
    }
    if (!norm(current.accountHolderName) && norm(account.accountName)) data.accountHolderName = account.accountName!.trim();
    return Object.keys(data).length ? [{ index, data }] : [];
  });
}
