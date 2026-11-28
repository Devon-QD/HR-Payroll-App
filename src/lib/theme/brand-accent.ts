import { normalizeHex } from "@/src/lib/color/hsv";

/** Default frost teal — matches globals.css --primary. */
export const DEFAULT_BRAND_ACCENT = "#0f766e";

export const BRAND_ACCENT_SETTING_CODE = "ui.brand_accent";

/** Green-family presets that fit the frost system (plus a few close cousins). */
export const BRAND_ACCENT_PRESETS = [
  { label: "Teal", hex: "#0f766e" },
  { label: "Emerald", hex: "#047857" },
  { label: "Forest", hex: "#166534" },
  { label: "Cyan", hex: "#0e7490" },
  { label: "Slate teal", hex: "#115e59" },
  { label: "Olive", hex: "#3f6212" },
] as const;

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
 * CSS custom properties for org brand accent.
 * Light: primary + frosted sidebar follow the pick.
 * Dark: chrome stays neutral; accent applied sparingly to primary/ring/brand.
 */
export function brandAccentCssVars(stored: string | null | undefined) {
  const hex = resolveBrandAccentHex(stored);
  const deep = mixHex(hex, 0.22, "#000000");
  const soft = mixHex(hex, 0.18, "#ffffff");
  const ringSoft = mixHex(hex, 0.45, "#ffffff");

  return {
    light: {
      "--primary": hex,
      "--brand": soft,
      "--ring": hex,
      "--sidebar": deep,
      "--sidebar-primary": hex,
      "--sidebar-ring": ringSoft,
      "--chart-1": soft,
      "--org-sidebar-gradient-top": hex,
      "--org-sidebar-gradient-bottom": deep,
      "--org-sidebar-active-fg": deep,
      "--org-sidebar-glow": hex,
    },
    dark: {
      "--primary": hex,
      "--brand": soft,
      "--ring": soft,
      "--chart-1": soft,
      "--org-sidebar-glow": hex,
    },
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
