import { normalizeHex } from "@/src/lib/color/hsv";

/**
 * Legacy organisation brand accent (`ui.brand_accent` DomainSetting).
 *
 * Kept read-only since the organisation colour themes landed
 * (`src/lib/theme/palettes.ts`): the stored value is mapped to the nearest
 * palette, or offered as the "custom" theme, and it still colours print
 * documents exactly as before. Nothing writes this setting any more.
 */

/** Original frost teal — the print-document default when no accent is stored. */
export const DEFAULT_BRAND_ACCENT = "#0f766e";

export const BRAND_ACCENT_SETTING_CODE = "ui.brand_accent";

export function resolveBrandAccentHex(
  stored: string | null | undefined,
): string {
  if (!stored?.trim()) return DEFAULT_BRAND_ACCENT;
  return normalizeHex(stored) ?? DEFAULT_BRAND_ACCENT;
}

function mixHex(hex: string, pct: number, toward: "#000000" | "#ffffff") {
  const n = hex.replace("#", "");
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  const t = toward === "#000000" ? 0 : 255;
  const f = (c: number) => Math.round(c + (t - c) * pct);
  const h = (v: number) => v.toString(16).padStart(2, "0");
  return `#${h(f(r))}${h(f(g))}${h(f(b))}`;
}

/**
 * Tokens print documents used before themes existed (the old light-mode
 * accent block), so a stored accent keeps colouring print exactly as before.
 */
export function legacyPrintAccentVars(stored: string | null | undefined) {
  const hex = resolveBrandAccentHex(stored);
  const soft = mixHex(hex, 0.18, "#ffffff");
  return {
    "--palette-primary": hex,
    "--brand": soft,
    "--ring": hex,
    "--sidebar-primary": hex,
    "--sidebar-ring": hex,
    "--chart-1": soft,
  } as const;
}

export function parseBrandAccentSetting(value: unknown): string {
  if (typeof value === "string") {
    return resolveBrandAccentHex(value);
  }
  if (
    value &&
    typeof value === "object" &&
    "hex" in value &&
    typeof (value as { hex: unknown }).hex === "string"
  ) {
    return resolveBrandAccentHex((value as { hex: string }).hex);
  }
  return DEFAULT_BRAND_ACCENT;
}
