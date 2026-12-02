/**
 * Board members (`workforceCategory = BOARD`) are paid through payroll only:
 * no leave balances, accrual, carry-forward, leave requests/approvals,
 * probation, appraisal, contract-expiry or vacation-forfeiture processing,
 * and they are not counted in HR figures. Existing board leave rows are left
 * in place and simply ignored — never deleted.
 *
 * Thin aliases over the one rule in `./staff-only` (kept so older imports
 * read the same). New code uses `staffOnlyEmployeeWhere()` directly.
 */

import {
  STAFF_EXCLUDED_WORKFORCE_CATEGORIES,
  isStaffMember,
  staffOnlyEmployeeWhere,
} from "@/src/modules/hr/lib/staff-only";

export const HR_EXCLUDED_WORKFORCE_CATEGORIES =
  STAFF_EXCLUDED_WORKFORCE_CATEGORIES;

export function isHrManagedWorkforce(
  category: string | null | undefined,
): boolean {
  return isStaffMember(category);
}

/** @deprecated Use `staffOnlyEmployeeWhere()`. */
export const hrManagedEmployeeWhere = staffOnlyEmployeeWhere();

export const BOARD_NOT_HR_MANAGED_MESSAGE =
  "Board members are paid through payroll only — leave, probation and appraisals do not apply.";
