/**
 * Pure capability evaluation (mirrors getUserCapabilities.can / canAny).
 *
 * There is deliberately no administrator short-circuit: SYSTEM_ADMINISTRATOR
 * receives its access through explicit RolePermission grants (see
 * `prisma/seed-access-roles.ts`), so every check reads the same grant list
 * for every role. Workflow approvals additionally require assignment or an
 * audited override (see `src/modules/hr/lib/workflow-step-authority.ts`).
 */

export const PAYROLL_VIEW_CAPABILITIES = [
  "payroll.view",
  "payroll.setup",
  "payroll.manage",
] as const;

export const PAYROLL_SETUP_CAPABILITIES = [
  "payroll.setup",
  "payroll.manage",
  "payroll.bank_accounts.create",
  "payroll.bank_accounts.update",
  "payroll.allocations.manage",
] as const;

export function hasCapability(
  granted: readonly string[],
  required: string,
): boolean {
  return granted.includes(required);
}

export function hasAnyCapability(
  granted: readonly string[],
  required: readonly string[],
): boolean {
  if (required.length === 0) {
    return true;
  }

  return required.some((permission) => granted.includes(permission));
}

/** Read payroll directories / payslips (not own /me payslip). */
export function canViewPayroll(granted: readonly string[]): boolean {
  return hasAnyCapability(granted, PAYROLL_VIEW_CAPABILITIES);
}

/** Edit employee payroll profiles / readiness setup. */
export function canSetupPayroll(granted: readonly string[]): boolean {
  return hasAnyCapability(granted, PAYROLL_SETUP_CAPABILITIES);
}

/** Create / recalculate / post / delete pay runs and statutory settings. */
export function canManagePayrollRuns(granted: readonly string[]): boolean {
  return hasCapability(granted, "payroll.manage");
}

/** Admin mutations must not succeed on view-only grants. */
export function canPerformAdminMutation(
  granted: readonly string[],
  writePermissions: readonly string[],
): boolean {
  if (granted.includes("administration.manage")) {
    return true;
  }

  return writePermissions.some((permission) => granted.includes(permission));
}
