/**
 * Pure payroll readiness evaluation.
 *
 * An employee is payroll-ready when blocking issues are resolved:
 * - when a contract exists, it must have a base salary above zero
 * - the NIS number is recorded (unless exempt from NIS)
 * - when paid by bank transfer:
 *   - at least one payment instruction exists
 *   - exactly one instruction is marked primary (receives remainder of net pay)
 *   - every non-primary instruction has a fixed amount greater than zero
 *   - ACH destinations need bank/institution, account number, holder name,
 *     and Savings/Chequing type
 *   - MANUAL destinations only need an institution name (paid outside ACH)
 * Soft warnings (do not block pay-run inclusion):
 *   - missing ABA/routing on ACH destinations (required later for ACH export)
 *   - routing present but institution not enabled for ACH credits
 */

import {
  isManualAccountPlaceholder,
  normalizeAchAccountType,
} from "@/src/modules/payroll/lib/ach-employee-fields";
import type { PayBasis } from "@/src/modules/payroll/lib/pay-basis";
import { toCents } from "@/src/modules/payroll/lib/money";
import {
  statutoryDefaultMismatchWarnings,
  type StatutoryDefaults,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

export type PayrollBankAccountInput = {
  bankName: string;
  accountNumber: string;
  /** ACH Individual Name — required for ACH destinations. */
  accountHolderName?: string | null;
  /** SAVINGS | CHEQUING — required for ACH destinations. */
  accountType?: string | null;
  /** ABA / routing — soft warning when missing on ACH destinations. */
  routingNumber?: string | null;
  /**
   * When the linked FI is known and `false`, soft-warn that ACH credits are
   * disabled for that bank (enable under Payroll → ACH banks).
   */
  supportsAchCredits?: boolean | null;
  /** Fixed amount for secondary accounts; null/undefined for primary remainder. */
  amount: number | null;
  isPrimary: boolean;
  /** MANUAL destinations skip ACH field checks and ACH export. */
  settlementMethod?: "ACH" | "MANUAL" | null;
};

export type PayrollReadinessInput = {
  hasCurrentContract: boolean;
  baseSalary: number | null;
  /** How the current contract is paid. Daily and hourly pay needs approved hours, checked by the pay run for each month. */
  payBasis?: PayBasis | null;
  nisNumber: string | null;
  birNumber: string | null;
  paymentMethod: "BANK_TRANSFER" | "CHEQUE" | "CASH";
  bankAccounts: PayrollBankAccountInput[];
  /** When true, NIS number is not required for readiness. */
  exemptFromNis?: boolean;
  /** When true, BIR number is not required for readiness. */
  exemptFromPaye?: boolean;
  exemptFromHealthSurcharge?: boolean;
  /** Payee workforce category (EMPLOYEE / BOARD / …). */
  workforceCategory?: string | null;
  /** Organisation default for this category (see workforce-statutory-defaults). */
  categoryStatutoryDefaults?: StatutoryDefaults | null;
  /** Mismatch warnings apply only to an existing profile. */
  hasProfile?: boolean;
};

export const SALARY_UNKNOWN = "Salary not known yet.";
export const SALARY_ZERO = "Current contract has no base salary.";

export type PayrollReadinessResult = {
  isReady: boolean;
  blockingIssues: string[];
  /** Informational — does not block pay-run inclusion. */
  softWarnings?: string[];
};

/** Sum fixed bank amounts in cents (primary remainder accounts are excluded). */
export function bankFixedAmountTotal(
  accounts: Pick<PayrollBankAccountInput, "amount" | "isPrimary">[],
): number {
  const totalCents = accounts.reduce((sum, account) => {
    if (account.isPrimary || account.amount == null) {
      return sum;
    }

    return sum + toCents(account.amount);
  }, 0);

  return totalCents / 100;
}

export function evaluatePayrollReadiness(
  input: PayrollReadinessInput,
): PayrollReadinessResult {
  const blockingIssues: string[] = [];
  const softWarnings: string[] = [];

  if (!input.hasCurrentContract) {
    softWarnings.push(
      "No active employment contract — paying on month-by-month basis (no contract salary).",
    );
  } else if (input.baseSalary == null) {
    blockingIssues.push(SALARY_UNKNOWN);
  } else if (input.baseSalary <= 0) {
    blockingIssues.push(SALARY_ZERO);
  }
  // Daily and hourly contracts are paid from approved hours: whether a
  // month's hours are approved is checked by the pay run, per month.

  if (!input.exemptFromNis && !input.nisNumber?.trim()) {
    blockingIssues.push("NIS number missing.");
  }

  if (!input.exemptFromPaye && !input.birNumber?.trim()) {
    softWarnings.push("BIR number missing.");
  }

  if (input.paymentMethod === "BANK_TRANSFER") {
    if (input.bankAccounts.length === 0) {
      blockingIssues.push("No payment instruction on file for bank transfer.");
    } else {
      if (
        input.bankAccounts.some((account) => !account.bankName.trim())
      ) {
        blockingIssues.push(
          "A payment instruction is missing its bank / institution.",
        );
      }

      const achAccounts = input.bankAccounts.filter(
        (account) => account.settlementMethod !== "MANUAL",
      );

      if (
        achAccounts.some(
          (account) =>
            !account.accountNumber.trim() ||
            isManualAccountPlaceholder(account.accountNumber),
        )
      ) {
        blockingIssues.push(
          "An ACH payment instruction is missing its account number.",
        );
      }

      if (
        achAccounts.some((account) => !account.accountHolderName?.trim())
      ) {
        blockingIssues.push(
          "Each ACH payment instruction needs an account holder name (ACH Individual Name).",
        );
      }

      if (
        achAccounts.some(
          (account) => !normalizeAchAccountType(account.accountType),
        )
      ) {
        blockingIssues.push(
          "Each ACH payment instruction needs account type Savings or Chequing (ACH Payment Type).",
        );
      }

      const primaryCount = input.bankAccounts.filter(
        (account) => account.isPrimary,
      ).length;

      if (primaryCount !== 1) {
        blockingIssues.push(
          "Exactly one payment instruction must be marked as primary (remainder).",
        );
      }

      for (const account of input.bankAccounts) {
        if (account.isPrimary) {
          continue;
        }

        if (account.amount == null || !(account.amount > 0)) {
          blockingIssues.push(
            "Each secondary payment instruction needs a fixed amount greater than zero.",
          );
          break;
        }
      }

      if (
        achAccounts.some(
          (account) => !account.routingNumber?.replace(/\D/g, ""),
        )
      ) {
        softWarnings.push(
          "ACH payment instruction missing ABA/routing number — required for ACH export (Settings → Banks & routing).",
        );
      } else if (
        achAccounts.some((account) => account.supportsAchCredits === false)
      ) {
        softWarnings.push(
          "Bank routing is not enabled for ACH credits — enable it under Settings → Banks & routing before generating an ACH file.",
        );
      }
    }
  }

  // e.g. a board member (PAYE only by default) whose profile is still liable
  // for NIS / Health Surcharge. Warning only; profiles are never auto-changed.
  softWarnings.push(
    ...statutoryDefaultMismatchWarnings({
      workforceCategory: input.workforceCategory,
      defaults: input.categoryStatutoryDefaults ?? null,
      profile: input.hasProfile
        ? {
            exemptFromNis: input.exemptFromNis ?? false,
            exemptFromHealthSurcharge: input.exemptFromHealthSurcharge ?? false,
            exemptFromPaye: input.exemptFromPaye ?? false,
          }
        : null,
    }),
  );

  return {
    isReady: blockingIssues.length === 0,
    blockingIssues,
    softWarnings,
  };
}
