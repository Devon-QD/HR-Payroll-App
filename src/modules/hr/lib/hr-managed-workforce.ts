/**
 * Board members (`workforceCategory = BOARD`) are paid through payroll only:
 * no leave balances, accrual, carry-forward, leave requests/approvals,
 * probation, appraisal, contract-expiry or vacation-forfeiture processing,
 * and they are not counted in HR figures. Existing board leave rows are left
 * in place and simply ignored — never deleted.
 *
 * Client-safe (no Prisma import); the where-fragment is structurally a
 * `Prisma.EmployeeWhereInput`.
 */

export const HR_EXCLUDED_WORKFORCE_CATEGORIES = ["BOARD"] as const;

export function isHrManagedWorkforce(
  category: string | null | undefined,
): boolean {
  return !HR_EXCLUDED_WORKFORCE_CATEGORIES.includes(
    (category ?? "") as (typeof HR_EXCLUDED_WORKFORCE_CATEGORIES)[number],
  );
}

/** Spread into an `employee` where to keep only HR-managed people. */
export const hrManagedEmployeeWhere = {
  workforceCategory: { notIn: [...HR_EXCLUDED_WORKFORCE_CATEGORIES] },
};

export const BOARD_NOT_HR_MANAGED_MESSAGE =
  "Board members are paid through payroll only — leave, probation and appraisals do not apply.";
