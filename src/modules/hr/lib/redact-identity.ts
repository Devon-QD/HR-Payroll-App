/**
 * Audit / log safe identity: last four only (or null when empty).
 * Use for NIS, BIR, national ID — never persist this form as the source of truth.
 */
export function redactIdentityForAudit(
  value: string | null | undefined,
): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return `••••${trimmed.slice(-4)}`;
}

/** Mask known statutory identity keys in audit JSON payloads. */
export function redactIdentityFieldsInRecord(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!record) {
    return null;
  }

  const keys = ["nisNumber", "birNumber", "idNumber"] as const;
  const next: Record<string, unknown> = { ...record };
  for (const key of keys) {
    if (key in next && typeof next[key] === "string") {
      next[key] = redactIdentityForAudit(next[key] as string);
    }
  }
  return next;
}

/** Identity fields that show masked on the record with an audited Reveal. */
export const REVEALABLE_IDENTITY_FIELDS = [
  "nisNumber",
  "birNumber",
  "idNumber",
] as const;

export type RevealableIdentityField = (typeof REVEALABLE_IDENTITY_FIELDS)[number];

export function isRevealableIdentityField(
  value: unknown,
): value is RevealableIdentityField {
  return (
    typeof value === "string" &&
    (REVEALABLE_IDENTITY_FIELDS as readonly string[]).includes(value)
  );
}

/**
 * Display mask for the record page: "•••• 5849". Short values (4 characters
 * or fewer) show only dots so the mask never equals the full value.
 */
export function maskIdentityForDisplay(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length <= 4) {
    return "••••";
  }
  return `•••• ${trimmed.slice(-4)}`;
}

/**
 * Who may reveal a masked identity value (field tiers, roadmap §2.2): the
 * employee themselves (`people.profile.view_own`), HR (`people.manage`) and
 * payroll (`payroll.view` / `payroll.manage`, for NIS and BIR filings).
 * Directory access alone shows the masked value only.
 */
export function canRevealEmployeeIdentity(input: {
  isOwnProfile: boolean;
  canViewOwnProfile: boolean;
  canManagePeople: boolean;
  canViewPayroll: boolean;
}): boolean {
  if (input.canManagePeople || input.canViewPayroll) return true;
  return input.isOwnProfile && input.canViewOwnProfile;
}
