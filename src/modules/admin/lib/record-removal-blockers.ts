/**
 * Plain reasons a delete is refused, worked out from counts (pure, so the
 * wording is tested). The record-removal service and the stock item delete
 * count the rows; these turn the counts into sentences.
 */

function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

function list(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Appraisals in a round that someone has submitted, signed or finished. */
export function appraisalRoundBlockers(startedCount: number): string[] {
  if (startedCount <= 0) return [];
  return [
    `${plural(startedCount, "appraisal")} in this round ${startedCount === 1 ? "has" : "have"} been submitted, signed or completed, and ${startedCount === 1 ? "it is kept as a record" : "they are kept as records"}. Close the round instead.`,
  ];
}

/**
 * The bank list is shared by every organisation on this install, so the
 * counts cover all of them (only numbers are shown, never another
 * organisation's details).
 */
export function bankBlockers(counts: { bankAccounts: number; paymentRecords: number; pendingChangeRequests: number }): string[] {
  const parts = [
    ...(counts.bankAccounts > 0 ? [plural(counts.bankAccounts, "employee bank account")] : []),
    ...(counts.paymentRecords > 0 ? [plural(counts.paymentRecords, "payment record")] : []),
    ...(counts.pendingChangeRequests > 0 ? [plural(counts.pendingChangeRequests, "bank change request")] : []),
  ];
  if (!parts.length) return [];
  return [`It is still used by ${list(parts)}. Switch it off instead, so nobody can choose it for new accounts.`];
}

export type LocationUseCounts = {
  children: number;
  custodyRecords: number;
  redirects: number;
  stockBalances: number;
  stockIssuedTo: number;
  stockMovementLines: number;
  stocktakeLines: number;
  /** Stock counts that list the place (no lines needed). */
  stockCounts?: number;
  stockRequests: number;
  stockReservations: number;
  registryRecords: number;
};

export function locationBlockers(counts: LocationUseCounts): string[] {
  const reasons: string[] = [];
  if (counts.children > 0) {
    reasons.push(`It has ${plural(counts.children, "location")} inside it. Delete or move those first.`);
  }
  if (counts.stockBalances > 0) {
    reasons.push(`It holds stock records for ${plural(counts.stockBalances, "item")}.`);
  }
  const parts = [
    ...(counts.custodyRecords > 0 ? [plural(counts.custodyRecords, "custody record")] : []),
    ...(counts.redirects > 0 ? [plural(counts.redirects, "merge redirect")] : []),
    ...(counts.stockMovementLines > 0 ? [plural(counts.stockMovementLines, "stock movement")] : []),
    ...(counts.stockIssuedTo > 0 ? [plural(counts.stockIssuedTo, "stock issue")] : []),
    ...(counts.stocktakeLines > 0 ? [plural(counts.stocktakeLines, "stock count line")] : []),
    ...((counts.stockCounts ?? 0) > 0 ? [plural(counts.stockCounts ?? 0, "stock count")] : []),
    ...(counts.stockRequests > 0 ? [plural(counts.stockRequests, "stock request")] : []),
    ...(counts.stockReservations > 0 ? [plural(counts.stockReservations, "stock set aside", "stock set-asides")] : []),
    ...(counts.registryRecords > 0 ? [plural(counts.registryRecords, "registry record")] : []),
  ];
  if (parts.length) reasons.push(`It is still used by ${list(parts)}.`);
  if (reasons.length && (parts.length || counts.stockBalances > 0)) reasons.push("Switch it off instead, so its history stays.");
  return reasons;
}

export type StockItemUseCounts = {
  movementLines: number;
  mergedFrom: number;
  requestLines: number;
  stocktakeLines: number;
  balances: number;
};

/** Reasons a stock item cannot be deleted (archive keeps it with its history). */
export function stockItemBlockers(counts: StockItemUseCounts): string[] {
  const parts = [
    ...(counts.movementLines > 0 ? [plural(counts.movementLines, "stock movement")] : []),
    ...(counts.requestLines > 0 ? [plural(counts.requestLines, "stock request line")] : []),
    ...(counts.stocktakeLines > 0 ? [plural(counts.stocktakeLines, "stock count line")] : []),
    ...(counts.balances > 0 ? [plural(counts.balances, "stock record", "stock records")] : []),
    ...(counts.mergedFrom > 0 ? [plural(counts.mergedFrom, "merged item")] : []),
  ];
  if (!parts.length) return [];
  return [`This item is still used by ${list(parts)}. Archive it instead, so its history stays.`];
}
