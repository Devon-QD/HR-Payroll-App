/**
 * Shared shell width for Settings hub + catalog destinations. Mixing `lg`/`md`
 * recenters `mx-auto` PageShell and shifts the title row when hopping between
 * Settings cards (leave ↔ admin ↔ payroll settings).
 */
export const SETTINGS_SHELL_SIZE = "xl" as const;

/**
 * Reserves room for header actions so the title stays put when the slot is
 * empty or narrower on a sibling settings page.
 */
export const SETTINGS_HEADER_ACTIONS_SLOT_CLASS =
  "flex min-h-9 min-w-[9rem] items-center justify-end gap-2";

export const SETTINGS_HUB_HREF = "/settings";
export const SETTINGS_BACK_LABEL = "Settings";
