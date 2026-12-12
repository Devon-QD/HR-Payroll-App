/**
 * Organisation switch: may people delete entries made in error or for
 * testing (see DELETABLE_RECORDS)? On while the
 * organisation is setting up and testing; switch it off for audit, after
 * which nothing can be deleted and the Delete buttons disappear.
 * Client-safe (no Prisma).
 */
export const RECORD_DELETION_SETTING_CODE = "records.deletion";

export const RECORD_DELETION_OFF_MESSAGE =
  "Deleting is switched off for audit (Settings → Security switches). Ask an administrator if this really needs removing.";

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
  "Appraisals, appraisal rounds and appraisal templates",
  "Settings lists people add: leave types and rules, holidays, letter templates, allowance and expense categories, pay components, banks, asset groups, categories, fields, classifications and locations, employment models and fields, registry types, destinations and categories, numbering sequences",
  "Letters, onboarding and offboarding checklists, recurring pay items, asset access grants and department roles, verification campaigns, registry records",
  "Sign-in accounts not linked to a person (people are deleted from their record)",
] as const;
