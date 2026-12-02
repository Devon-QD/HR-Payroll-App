/**
 * The one Board rule (owner decision, 2 Dec 2026).
 *
 * Board members (`hr.employees.workforceCategory = 'BOARD'`) are payroll-only
 * payees: the app pays them (PAYE only) and does no HR work for them. They
 * have no login, no leave, no routing, no lifecycle, and are not counted in
 * HR figures. Their home is Payroll → Board members.
 *
 * One exception (owner decision, 2 Dec 2026): Board members may hold company
 * assets, which must be tracked. Asset loaders are Board-inclusive and carry
 * `// board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)`;
 * see `src/modules/assets/lib/asset-holder.ts`.
 *
 * Every people-related list, count, search and report uses
 * {@link staffOnlyEmployeeWhere} by default. Loaders that must see Board
 * members (payroll) say so with a `// board-allowed: <reason>` comment; the
 * guard test `staff-only-guard.test.ts` enforces this.
 *
 * Client-safe (no Prisma import). The where-fragments are structurally
 * `Prisma.EmployeeWhereInput` / `Prisma.UserWhereInput`.
 */

export const BOARD_WORKFORCE_CATEGORY = "BOARD" as const;

/** Categories left out of every HR list, count, search and report. */
export const STAFF_EXCLUDED_WORKFORCE_CATEGORIES = [
  BOARD_WORKFORCE_CATEGORY,
] as const;

type ExcludedCategory = (typeof STAFF_EXCLUDED_WORKFORCE_CATEGORIES)[number];

export function isBoardMember(category: string | null | undefined): boolean {
  return category === BOARD_WORKFORCE_CATEGORY;
}

/** True for everyone the HR side manages (everyone but the Board). */
export function isStaffMember(category: string | null | undefined): boolean {
  return !STAFF_EXCLUDED_WORKFORCE_CATEGORIES.includes(
    (category ?? "") as ExcludedCategory,
  );
}

/**
 * Employee where-fragment that keeps staff only. Spread it into an employee
 * where, or use it as a relation filter (`employee: staffOnlyEmployeeWhere()`).
 *
 * `includeBoard: true` returns an empty fragment (HR's "Include Board
 * members" chip on People).
 */
export function staffOnlyEmployeeWhere(
  options: { includeBoard?: boolean } = {},
): { workforceCategory?: { notIn: ExcludedCategory[] } } {
  if (options.includeBoard) {
    return {};
  }
  return {
    workforceCategory: { notIn: [...STAFF_EXCLUDED_WORKFORCE_CATEGORIES] },
  };
}

/**
 * User where-fragment: users not linked to an employee (administrators,
 * service accounts) plus users linked to a staff employee.
 */
export function staffOnlyUserWhere(): {
  OR: Array<
    | { employeeId: null }
    | { employee: ReturnType<typeof staffOnlyEmployeeWhere> }
  >;
} {
  return {
    OR: [{ employeeId: null }, { employee: staffOnlyEmployeeWhere() }],
  };
}

/** Board members only (Payroll → Board members). */
export function boardOnlyEmployeeWhere(): {
  workforceCategory: typeof BOARD_WORKFORCE_CATEGORY;
} {
  return { workforceCategory: BOARD_WORKFORCE_CATEGORY };
}

export const BOARD_NO_ACCESS_MESSAGE =
  "This account has no access. Board members are paid through payroll only and do not sign in to the app.";

/** Where a Board member's record lives. */
export function boardMemberRecordHref(employeeId: string): string {
  return `/payroll/board/${employeeId}`;
}
