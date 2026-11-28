/**
 * Shared shell width for People / Leave hubs. Match Payroll `xl` so switching
 * modules does not recentre the content column.
 */
export const PEOPLE_SHELL_SIZE = "xl" as const;

/**
 * Reserves room for hub header actions so the title stays put when the
 * action cluster is empty or narrower on a sibling hub.
 */
export const PEOPLE_HEADER_ACTIONS_SLOT_CLASS =
  "flex min-h-9 min-w-[9rem] items-center justify-end gap-2";
