import { isBoardMember } from "@/src/modules/hr/lib/staff-only";

/**
 * Board members are payroll-only payees with no app login (owner decision,
 * 2 Dec 2026). A user linked to a Board employee may not sign in, and an
 * existing session stops working at once. The account row is not changed
 * here: deactivating those accounts is a separate, owner-approved step.
 */
export function isBoardLinkedUser(user: {
  employee?: { workforceCategory: string | null } | null;
}): boolean {
  return isBoardMember(user.employee?.workforceCategory ?? null);
}
