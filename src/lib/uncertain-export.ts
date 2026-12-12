/**
 * Bank export entries that may not be real downloads.
 *
 * Until v0.98.1 the app's links requested bank files in the background as soon
 * as a page showed them, and every request was logged as an export. Audit
 * entries are never edited, so the app says which ones cannot be relied on.
 */
export const DOWNLOADS_ON_CLICK_SINCE = new Date("2026-12-12T11:57:18.000Z");

export const UNCERTAIN_EXPORT_LABEL = "May be automatic";
export const UNCERTAIN_EXPORT_NOTE =
  "May be automatic: before 12 Dec 2026, opening a page could log a bank export without a download.";

export function isUncertainBankExport(event: {
  action: string;
  entityType: string;
  newValues: unknown;
  createdAt: Date | string;
}): boolean {
  if (event.action !== "EXPORT" || event.entityType !== "PayRun") return false;
  const values = event.newValues;
  if (!values || typeof values !== "object" || Array.isArray(values)) return false;
  return (
    (values as Record<string, unknown>).exportKind === "BANK" &&
    new Date(event.createdAt) < DOWNLOADS_ON_CLICK_SINCE
  );
}

/**
 * Whether a bank export entry proves the bank worksheet step. An uncertain one
 * does not while the run is open; a finished run keeps the history it had.
 */
export function countsAsBankWorksheet(uncertain: boolean, runStatus: string): boolean {
  return !uncertain || runStatus === "CLOSED" || runStatus === "RECONCILED";
}
