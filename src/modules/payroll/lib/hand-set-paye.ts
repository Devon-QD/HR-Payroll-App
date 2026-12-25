/**
 * PAYE typed in by hand is taken as typed. This says so when it is more than
 * the app works out for the period, or takes the year above the year's tax.
 * Pure, no Prisma.
 */
const PREFIX = "PAYE set by hand";
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Rounding a payslip by hand is not worth a warning. */
const TOLERANCE = 1;

export function handSetPayeWarning(input: {
  amount: number;
  /** The app's own working, before the amount typed in; null when it has none. */
  paye: { monthlyPaye: number; annualTax?: number; payePaidYtdBefore?: number; payePositionStatus?: string } | null;
  exempt: boolean;
}): string | null {
  const { amount, paye } = input;
  if (input.exempt) {
    return amount > TOLERANCE ? `${PREFIX} (${money(amount)}), but they are marked as not paying PAYE.` : null;
  }
  if (!paye) return null;
  const parts: string[] = [];
  if (amount - paye.monthlyPaye > TOLERANCE) {
    parts.push(`${PREFIX} (${money(amount)}) is ${money(amount - paye.monthlyPaye)} more than the app works out (${money(paye.monthlyPaye)}).`);
  }
  if (amount > 0 && paye.annualTax != null && paye.payePaidYtdBefore != null) {
    const year = paye.payePaidYtdBefore + amount;
    if (year - paye.annualTax > TOLERANCE) {
      parts.push(`${parts.length > 0 ? "It" : `${PREFIX} (${money(amount)})`} brings PAYE this year to ${money(year)}, above the year's tax of ${money(paye.annualTax)}.`);
    }
  }
  if (parts.length === 0) return null;
  if (paye.payePositionStatus === "PRIOR_EMPLOYMENT_DATA_REQUIRED" || paye.payePositionStatus === "UNKNOWN_PREVIOUS_INCOME") {
    parts.push("Pay from earlier this year is not recorded, so the app's figure may be too low.");
  }
  return parts.join(" ");
}

/** On an extra payment: the month's PAYE stays as typed, whatever is added. */
export const HAND_SET_PAYE_ON_EXTRA = `${PREFIX} for this month, so no extra PAYE was taken on the added lines.`;

export const isHandSetPayeWarning = (text: string) => text.startsWith(PREFIX);
