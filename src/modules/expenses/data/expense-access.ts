import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

/** Payroll (pays claims, sees all) and HR (sees all, sets categories). */
export const EXPENSE_ADMIN_PERMISSIONS = ["payroll.manage", "people.manage"] as const;

export function isExpenseAdmin(capabilities: Pick<UserCapabilities, "permissions"> & { canAny?: (...p: string[]) => boolean }): boolean {
  return EXPENSE_ADMIN_PERMISSIONS.some((code) => capabilities.permissions.includes(code));
}

/** Who may see one claim: the claimant, its approver, or HR / payroll. */
export function canViewClaim(
  claim: { employeeId: string; approverUserId: string | null },
  viewer: { userId: string; employeeId: string | null; admin: boolean },
): boolean {
  return viewer.admin || claim.employeeId === viewer.employeeId || claim.approverUserId === viewer.userId;
}

/** Who may approve: the assigned approver, or HR / payroll (also when nobody is assigned). */
export function canDecideClaim(
  claim: { approverUserId: string | null; employeeId: string },
  viewer: { userId: string; employeeId: string | null; admin: boolean },
): boolean {
  if (claim.employeeId === viewer.employeeId) return false; // never your own
  return claim.approverUserId === viewer.userId || viewer.admin;
}
