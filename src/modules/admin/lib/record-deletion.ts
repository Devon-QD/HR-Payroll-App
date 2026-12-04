/**
 * Organisation switch: may people delete entries made in error or for
 * testing (cases, help requests, expense claims, policies)? On while the
 * organisation is setting up and testing; switch it off for audit, after
 * which nothing can be deleted and the Delete buttons disappear.
 * Client-safe (no Prisma).
 */
export const RECORD_DELETION_SETTING_CODE = "records.deletion";

export const RECORD_DELETION_OFF_MESSAGE =
  "Deleting is switched off for audit (Settings → Deleting records). Ask an administrator if this really needs removing.";

/** A missing setting means allowed (testing); only an explicit false switches it off. */
export function parseRecordDeletion(value: unknown): { enabled: boolean } {
  if (value && typeof value === "object" && !Array.isArray(value) && (value as { enabled?: unknown }).enabled === false) {
    return { enabled: false };
  }
  return { enabled: true };
}

/** The four kinds of entry the switch covers (shown on the settings page). */
export const DELETABLE_RECORDS = [
  "Cases (disciplinary and grievance)",
  "Help requests (deleted by HR or the desk)",
  "Expense claims (not on a pay run or paid)",
  "Policies (signatures already given are always kept)",
] as const;
