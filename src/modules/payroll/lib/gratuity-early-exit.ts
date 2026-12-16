import { monthsWorked } from "@/src/modules/payroll/lib/calculate-gratuity";

export { monthsWorked };

/** What a person gets when their contract ends before its end date. */
export const EARLY_EXIT_GRATUITY = ["TIME_WORKED", "NONE"] as const;
export type EarlyExitGratuity = (typeof EARLY_EXIT_GRATUITY)[number];

export const EARLY_EXIT_LABELS: Record<EarlyExitGratuity, string> = {
  TIME_WORKED: "For time worked",
  NONE: "No gratuity",
};

export function parseEarlyExitGratuity(value: unknown): EarlyExitGratuity | null {
  return EARLY_EXIT_GRATUITY.find((choice) => choice === value) ?? null;
}

/** The day gratuity counts to: the last working day when it comes first. */
export function gratuityEnd(contract: {
  endDate: Date | null;
  terminationDate?: Date | null;
}): { end: Date | null; early: boolean } {
  const last = contract.terminationDate ?? null;
  if (last && contract.endDate && last < contract.endDate) return { end: last, early: true };
  return { end: contract.endDate ?? last, early: false };
}

/**
 * Why a saved settlement cannot be approved or paid yet, or null. Contracts
 * that run their full term are never held up here.
 */
export function earlyExitBlocker(input: {
  contract: { endDate: Date | null; terminationDate: Date | null };
  choice: EarlyExitGratuity | null;
  /** The end date the saved amounts were worked out to (yyyy-mm-dd). */
  calculatedTo: string | null;
}): string | null {
  const { end, early } = gratuityEnd(input.contract);
  if (early && !input.choice) {
    return "This contract ends early. Choose gratuity for time worked or no gratuity first.";
  }
  if ((early || input.choice) && input.calculatedTo !== (end?.toISOString().slice(0, 10) ?? null)) {
    return "The last day changed after this gratuity was saved. Void it or save it again to work it out to the new date.";
  }
  return null;
}

/** The end date stored in a settlement's calculation snapshot. */
export function snapshotEndDate(snapshot: unknown): string | null {
  const contract = (snapshot as { contract?: { endDate?: unknown } } | null)?.contract;
  return typeof contract?.endDate === "string" ? contract.endDate : null;
}
