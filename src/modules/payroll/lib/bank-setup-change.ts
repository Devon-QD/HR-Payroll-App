/**
 * Pure check: would saving this payroll profile change where pay goes?
 * Used to require a fresh MFA step-up only for real bank-detail changes
 * (unchanged accounts come back from the form masked as `••••1234`).
 */

import { isManualAccountPlaceholder } from "@/src/modules/payroll/lib/ach-employee-fields";
import { isMaskedAccountDisplay } from "@/src/modules/payroll/lib/bank-account-crypto";

export type ExistingBankDestination = {
  financialInstitutionId: string | null;
  bankName: string;
  routingNumber: string | null;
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

  // A full number was typed: treat as a change (we never compare plaintext).
  return false;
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
      (account.financialInstitutionId ?? null) !==
        (current.financialInstitutionId ?? null) ||
      norm(account.bankName) !== norm(current.bankName) ||
      norm(account.routingNumber) !== norm(current.routingNumber) ||
      norm(account.accountName) !== norm(current.accountHolderName) ||
      norm(account.accountType) !== norm(current.accountType) ||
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
