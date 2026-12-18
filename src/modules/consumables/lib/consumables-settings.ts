/**
 * Organisation-wide choices for supplies (one editor: Settings → Assets →
 * Consumables → Alerts and orders). Item and store levels live on their own
 * rows, not here. Client-safe.
 */

/** camelCase on purpose: dotted lower-case codes read as permission codes. */
export const CONSUMABLES_SETTING_CODE = "assets.consumablesOptions";

export type ConsumablesSettings = {
  /** Bell notification when a store drops to its low level. */
  notifyLowStock: boolean;
  /** Also email it to the same people. */
  emailLowStock: boolean;
  /** Orders at or under this total go straight to Approved; 0 = every order needs a second person. */
  autoApproveUpTo: number;
  /** A cartridge swapped below this share of its rated pages is flagged as an early swap. */
  earlySwapPercent: number;
  /** Days ahead of the expiry date that items show as expiring. */
  expiryWarningDays: number;
};

export const DEFAULT_CONSUMABLES_SETTINGS: ConsumablesSettings = {
  notifyLowStock: true,
  emailLowStock: false,
  autoApproveUpTo: 0,
  earlySwapPercent: 60,
  expiryWarningDays: 60,
};

const whole = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? Math.round(value) : fallback;

export function parseConsumablesSettings(value: unknown): ConsumablesSettings {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const d = DEFAULT_CONSUMABLES_SETTINGS;
  return {
    notifyLowStock: typeof v.notifyLowStock === "boolean" ? v.notifyLowStock : d.notifyLowStock,
    emailLowStock: typeof v.emailLowStock === "boolean" ? v.emailLowStock : d.emailLowStock,
    autoApproveUpTo: whole(v.autoApproveUpTo, 0, 10_000_000, d.autoApproveUpTo),
    earlySwapPercent: whole(v.earlySwapPercent, 1, 100, d.earlySwapPercent),
    expiryWarningDays: whole(v.expiryWarningDays, 1, 365, d.expiryWarningDays),
  };
}
