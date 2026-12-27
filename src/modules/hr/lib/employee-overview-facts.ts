/**
 * Pure helpers for the round 4 employee Overview ("every fact once").
 */

export type MissingDetailsInput = {
  workEmail: string | null;
  phone: string | null;
  personalEmail: string | null;
  address: string | null;
  dateOfBirth: string | null;
  preferredName: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  nisNumber: string | null;
  birNumber: string | null;
  idNumber: string | null;
  workforceCategory: string | null;
};

function blank(value: string | null | undefined): boolean {
  return !value || value.trim() === "";
}

/**
 * Details still to add, in reading order, as lowercase labels for the
 * one-line "N details missing" note. Board members are payroll-only, so
 * HR-only details (preferred name, emergency contact) are not asked for.
 */
export function missingEmployeeDetails(input: MissingDetailsInput): string[] {
  const isBoard = input.workforceCategory === "BOARD";
  const missing: string[] = [];
  if (blank(input.workEmail)) missing.push("work email");
  if (blank(input.phone)) missing.push("phone");
  if (!isBoard && blank(input.preferredName)) missing.push("preferred name");
  if (blank(input.dateOfBirth)) missing.push("date of birth");
  if (blank(input.personalEmail)) missing.push("personal email");
  if (blank(input.address)) missing.push("address");
  if (!isBoard && blank(input.emergencyContactName) && blank(input.emergencyContactPhone)) {
    missing.push("emergency contact");
  }
  if (blank(input.nisNumber)) missing.push("NIS number");
  if (blank(input.birNumber)) missing.push("BIR number");
  if (blank(input.idNumber)) missing.push("ID number");
  return missing;
}

/** How many details `missingEmployeeDetails` looks for. */
export const employeeDetailCount = (workforceCategory: string | null | undefined) => (workforceCategory === "BOARD" ? 8 : 10);

function parseIso(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/**
 * Contract length for "Fixed-term · 3 years". Counts whole months from
 * start to the day after the end date (1 Jul 2026 – 30 Jun 2029 = 3 years).
 * Returns null for open-ended or invalid terms.
 */
export function contractLengthLabel(
  startDate: string,
  endDate: string | null,
): string | null {
  if (!endDate) return null;
  const start = parseIso(startDate);
  const endRaw = parseIso(endDate);
  if (!start || !endRaw) return null;
  // Day after the end date, so an inclusive term ends on a whole month.
  const after = new Date(Date.UTC(endRaw.y, endRaw.m - 1, endRaw.d + 1));
  let months =
    (after.getUTCFullYear() - start.y) * 12 + (after.getUTCMonth() + 1 - start.m);
  if (after.getUTCDate() < start.d) months -= 1;
  if (months <= 0) {
    const days = Math.round(
      (after.getTime() - Date.UTC(start.y, start.m - 1, start.d)) / 86_400_000,
    );
    if (days <= 0) return null;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} year${years === 1 ? "" : "s"}`;
  }
  return `${months} month${months === 1 ? "" : "s"}`;
}

const HYPHENATED: Record<string, string> = {
  "part time": "part-time",
  "fixed term": "fixed-term",
};

/** "FIXED_TERM" → "Fixed-term"; other enum values in sentence case. */
export function enumSentence(value: string): string {
  const words = value.replaceAll("_", " ").toLowerCase();
  const text = HYPHENATED[words] ?? words;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
