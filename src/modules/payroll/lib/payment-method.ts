export type PaymentMethodCode = "BANK_TRANSFER" | "CHEQUE" | "CASH";

/**
 * How somebody is paid, from the setting ("CASH") or from the words kept on
 * their payslip ("Cash"). Anything else means the bank.
 */
export function paymentMethodCode(value: string | null | undefined): PaymentMethodCode {
  const code = value?.trim().toUpperCase().replace(/\s+/g, "_");
  return code === "CASH" || code === "CHEQUE" ? code : "BANK_TRANSFER";
}

/** Paid in cash or by cheque, so never in a bank file, whatever account is on file. */
export function isPaidOutsideBank(value: string | null | undefined): boolean {
  return paymentMethodCode(value) !== "BANK_TRANSFER";
}

/** Why a bank file made before somebody was left out must not be used, or null. */
export function paidOutsideBankBlocker(people: readonly { employeeName: string; paymentMethod: string }[]): string | null {
  const names = [...new Set(people.filter((person) => isPaidOutsideBank(person.paymentMethod)).map((person) => person.employeeName))];
  if (names.length === 0) return null;
  return `${names.join(", ")} ${names.length === 1 ? "is" : "are"} paid in cash or by cheque, but ${names.length === 1 ? "is" : "are"} in this bank file. Cancel it under Payments, then make a new one.`;
}
