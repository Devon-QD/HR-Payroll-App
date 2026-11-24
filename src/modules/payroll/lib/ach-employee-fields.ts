/**
 * Align employee payment-instruction capture with First Citizens ACH template fields.
 *
 * First Citizens manual entry (per payment):
 *   Individual Name | Individual ID | ABA Number | Account Number |
 *   Payment Type | Purpose Code | Amount | Addenda
 *
 * Mapping into Q-NXUS:
 *   Individual Name  → account holder name (required on employee instruction)
 *   Individual ID    → HR employee number (not captured on bank form)
 *   ABA Number       → financial institution (display name / routing when known)
 *   Account Number   → encrypted account number (required)
 *   Payment Type     → Savings Credit | Checking Credit from account type
 *   Purpose Code     → organization / bank-export profile (not per employee)
 *   Amount           → payroll allocation / payslip (not typed on setup)
 *   Addenda          → batch global addenda (optional; not per employee)
 *
 * Not required for FCB ACH entry (kept optional / omitted from primary UI):
 *   Branch / transit, nickname, discretionary per-employee addenda
 */

export const ACH_EMPLOYEE_ACCOUNT_TYPES = ["SAVINGS", "CHEQUING"] as const;

export type AchEmployeeAccountType = (typeof ACH_EMPLOYEE_ACCOUNT_TYPES)[number];

export function isAchEmployeeAccountType(
  value: string | null | undefined,
): value is AchEmployeeAccountType {
  return value === "SAVINGS" || value === "CHEQUING";
}

/** Normalize UI / import values into ACH account types. */
export function normalizeAchAccountType(
  value: string | null | undefined,
): AchEmployeeAccountType | null {
  if (!value?.trim()) {
    return null;
  }
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "_");
  if (normalized === "SAVINGS" || normalized === "SAVING") {
    return "SAVINGS";
  }
  if (
    normalized === "CHEQUING" ||
    normalized === "CHECKING" ||
    normalized === "CURRENT"
  ) {
    return "CHEQUING";
  }
  return null;
}

export type BankSettlementMethodCode = "ACH" | "MANUAL";

/** Stored when a manual destination has no real account number yet. */
export const MANUAL_ACCOUNT_PLACEHOLDER = "MANUAL";

export function isManualAccountPlaceholder(
  accountNumber: string | null | undefined,
): boolean {
  return (accountNumber?.trim().toUpperCase() ?? "") === MANUAL_ACCOUNT_PLACEHOLDER;
}

/**
 * True when a payment allocation / bank line is paid outside the ACH file.
 * Prefer linked settlementMethod; fall back to MANUAL placeholder account
 * numbers and unlinked lines that match an employee MANUAL destination by bank name.
 */
export function isOutsideAchSettlement(input: {
  linkedSettlementMethod?: "ACH" | "MANUAL" | null;
  accountNumber?: string | null;
  bankName?: string | null;
  /** Lowercased bank names of the employee's active MANUAL destinations. */
  manualBankNames?: ReadonlySet<string> | readonly string[] | null;
}): boolean {
  if (input.linkedSettlementMethod === "MANUAL") {
    return true;
  }
  if (isManualAccountPlaceholder(input.accountNumber)) {
    return true;
  }
  if (input.linkedSettlementMethod === "ACH") {
    return false;
  }
  const bankKey = input.bankName?.trim().toLowerCase() ?? "";
  if (!bankKey || !input.manualBankNames) {
    return false;
  }
  if (input.manualBankNames instanceof Set) {
    return input.manualBankNames.has(bankKey);
  }
  return input.manualBankNames.some(
    (name) => name.trim().toLowerCase() === bankKey,
  );
}

export type AchEmployeeInstructionValidationInput = {
  bankName: string;
  accountNumber: string;
  accountHolderName: string | null | undefined;
  accountType: string | null | undefined;
  financialInstitutionId?: string | null;
  /** Defaults to ACH. MANUAL skips routing / account digit rules. */
  settlementMethod?: BankSettlementMethodCode | null;
};

export type AchEmployeeInstructionValidationResult = {
  ok: boolean;
  errors: string[];
};

/**
 * Manual destinations: institution name only. Paid outside ACH export.
 */
export function validateManualPaymentInstructionFields(input: {
  bankName: string;
  financialInstitutionId?: string | null;
}): AchEmployeeInstructionValidationResult {
  const errors: string[] = [];
  if (!input.bankName.trim() && !input.financialInstitutionId) {
    errors.push("Institution name is required for a manual payment.");
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Fields the employee payment-instruction UI must collect for ACH readiness.
 * Pass settlementMethod MANUAL to require only the institution name.
 */
export function validateAchEmployeeInstructionFields(
  input: AchEmployeeInstructionValidationInput,
): AchEmployeeInstructionValidationResult {
  if (input.settlementMethod === "MANUAL") {
    return validateManualPaymentInstructionFields(input);
  }

  const errors: string[] = [];
  if (!input.bankName.trim() && !input.financialInstitutionId) {
    errors.push("Bank / institution (ACH ABA) is required.");
  }
  if (!input.accountNumber.trim()) {
    errors.push("Account number is required.");
  } else if (input.accountNumber.replace(/\D/g, "").length < 4) {
    errors.push("Account number must include at least 4 digits.");
  }
  if (!input.accountHolderName?.trim()) {
    errors.push(
      "Account holder name (ACH Individual Name) is required.",
    );
  }
  if (!normalizeAchAccountType(input.accountType)) {
    errors.push(
      "Account type must be Savings or Chequing (ACH Payment Type).",
    );
  }
  return { ok: errors.length === 0, errors };
}

export const ACH_FIELD_HELP = {
  section:
    "Payment instructions for bank transfer / ACH. Fields match First Citizens Business Online entry requirements. Mark a destination as manual when the institution cannot receive ACH yet — it still splits pay, but is paid outside the ACH file.",
  institution: "Bank / institution (ACH ABA Number)",
  accountHolder: "Account holder name (ACH Individual Name)",
  accountNumber: "Account number",
  accountType: "Account type → ACH Payment Type (Savings or Checking Credit)",
  allocation:
    "How this account shares net pay. Amounts are calculated at payroll time — Purpose Code and Addenda are set on the bank export profile / batch, not here.",
  settlementManual:
    "Pay manually (not via ACH) — no routing or ACH account number required. Use for institutions that do not support ACH yet.",
} as const;
