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
  "flex min-h-9 min-w-[9rem] items-center justify-end";
