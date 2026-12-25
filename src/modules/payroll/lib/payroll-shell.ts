/**
 * Shared shell width for Payroll hubs + pay-run workspace. Mixing `lg`/`xl`
 * recenters `mx-auto` PageShell and shifts the identity row horizontally
 * when opening a run from Runs.
 */
export const PAYROLL_SHELL_SIZE = "xl" as const;

/**
 * Reserves room for hub / workspace header actions so the identity title
 * stays put when the slot is empty (e.g. non-overview pay-run tabs).
 */
export const PAYROLL_HEADER_ACTIONS_SLOT_CLASS =
  "flex w-full min-h-10 min-w-0 max-w-full flex-wrap items-center justify-end gap-2 max-lg:empty:hidden lg:w-auto lg:min-w-[9rem]";

/**
 * Payroll hub pages: they share one header and the Payroll nav (layout
 * chrome), so moving between them changes only the body.
 */
export const PAYROLL_HUB_PATHS = [
  "/payroll",
  "/payroll/runs",
  "/payroll/expenses",
  "/payroll/salaries",
  "/payroll/board",
  "/payroll/gratuity",
  "/payroll/bank-changes",
  "/payroll/calculator",
] as const;
