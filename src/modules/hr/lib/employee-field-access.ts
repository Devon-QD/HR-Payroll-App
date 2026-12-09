/**
 * Field tiers on an employee record (roadmap §2.2, delegated decision):
 * - Directory (name, job, department, work email, phone, manager): anyone
 *   who can open the record.
 * - Personal (personal email, address, date of birth, emergency contact):
 *   the employee and HR only.
 * - Identity (NIS, BIR, ID numbers): masked for everyone; the employee, HR
 *   and payroll can reveal (audited).
 *
 * Applied in the loader, so hidden values never reach the browser.
 */

export type EmployeeFieldAccess = {
  personal: boolean;
  /** Emergency contact: the personal tier, plus the employee's direct manager. */
  emergency?: boolean;
  identityReveal: boolean;
};

export function resolveEmployeeFieldAccess(input: {
  isOwnProfile: boolean;
  canManagePeople: boolean;
  canViewPayroll: boolean;
  isDirectManager?: boolean;
}): EmployeeFieldAccess {
  const personal = input.isOwnProfile || input.canManagePeople;
  return {
    personal,
    emergency: personal || Boolean(input.isDirectManager),
    identityReveal: personal || input.canViewPayroll,
  };
}

export const PERSONAL_TIER_FIELDS = [
  "personalEmail",
  "address",
  "dateOfBirth",
  "emergencyContactName",
  "emergencyContactPhone",
  "emergencyContactRelationship",
] as const;

/**
 * A copy with the personal tier blanked when the viewer may not see it.
 * The emergency contact list (`emergencyContacts`), when present, is
 * emptied with the single emergency contact fields.
 */
export function withFieldTiers<
  T extends Record<(typeof PERSONAL_TIER_FIELDS)[number], unknown> & { emergencyContacts?: unknown[] },
>(record: T, access: EmployeeFieldAccess): T {
  if (access.personal) return record;
  const copy = { ...record };
  for (const field of PERSONAL_TIER_FIELDS) {
    if (access.emergency && field.startsWith("emergencyContact")) continue;
    (copy as Record<string, unknown>)[field] = null;
  }
  if (!access.emergency && "emergencyContacts" in copy) {
    (copy as Record<string, unknown>).emergencyContacts = [];
  }
  return copy;
}
