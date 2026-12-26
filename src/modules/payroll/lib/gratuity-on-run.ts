/** Which gratuities a pay run really pays, and the words shown about it. Client-safe. */

type OnRun = { id: string; employeeId: string; grossAmount: { toString(): string } };
type PaidLine = { employeeId: string; amount: { toString(): string } };

const cents = (value: { toString(): string }) => Math.round(Number(value.toString()) * 100);

/**
 * Of the gratuities on a run, those its payslips pay. `lines` are the gratuity
 * lines of included payslips only, and each line pays one gratuity: the one of
 * the same amount first, else the one left for that person.
 */
export function gratuitiesPaidByLines(settlements: readonly OnRun[], lines: readonly PaidLine[]): Set<string> {
  const paid = new Set<string>();
  const left = [...lines];
  for (const exact of [true, false]) {
    for (const row of settlements) {
      if (paid.has(row.id)) continue;
      const at = left.findIndex((line) => line.employeeId === row.employeeId && (!exact || cents(line.amount) === cents(row.grossAmount)));
      if (at < 0) continue;
      left.splice(at, 1);
      paid.add(row.id);
    }
  }
  return paid;
}

export const LEFT_OUT_GRATUITY =
  "Their gratuity is not paid while they are left out. If they are still left out when the run is posted, it stays approved and waits for another pay run.";

/** On a posted run: true for runs from before this rule too, so it doesn't say where the gratuity is now. */
export const LEFT_OUT_GRATUITY_POSTED = "Their gratuity was not paid on this run. The Gratuity page shows where it is now.";

/** Why the tax line can't come off by itself. */
export function gratuityTaxHeld(fromSettlement: boolean): string {
  return fromSettlement
    ? "This tax belongs to the gratuity on the same payslip, so it can't come off by itself. Remove the gratuity instead, and its tax comes off with it."
    : "This tax belongs to the gratuity on the same payslip. Remove the gratuity first, then this line.";
}
