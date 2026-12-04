import { hexToRgb, normalizeHex } from "@/src/lib/color/hsv";
import { parseBrandAccentSetting } from "@/src/lib/theme/brand-accent";

/**
 * Organisation colour themes (light values; dark ones are derived in
 * globals.css "Dark theme"). Values come from the approved
 * mock-up (`docs/hr-rebuild/mockups/index.html`, `[data-theme=…]`).
 * The same values live as CSS token sets in `app/globals.css`; the
 * `palette tokens stay in sync` test keeps the two aligned.
 */
export const THEME_PALETTE_IDS = [
  "edge",
  "trust",
  "emerald",
  "indigo",
  "teal",
  "slate",
  "terracotta",
] as const;

export type ThemePaletteId = (typeof THEME_PALETTE_IDS)[number];

/** A palette id, or "custom" when an existing brand accent fits none. */
export type OrgThemePalette = ThemePaletteId | "custom";

export type ThemePalette = {
  id: ThemePaletteId;
  label: string;
  description: string;
  primary: string;
  primaryHover: string;
  tint: string;
  canvas: string;
  heading: string;
};

export const THEME_PALETTES: readonly ThemePalette[] = [
  {
    // Inverted Edge brand violet (src/config/brand.ts) — the product default.
    id: "edge",
    label: "EdgeConnect Violet",
    description: "Default · the EdgeConnect brand",
    primary: "#4f1bf0",
    primaryHover: "#4116c5",
    tint: "#ede8fe",
    canvas: "#f8f7fe",
    heading: "#1e1640",
  },
  {
    id: "trust",
    label: "Trust Blue",
    description: "Calm, dependable",
    primary: "#3563d9",
    primaryHover: "#284fba",
    tint: "#eaf0ff",
    canvas: "#f6f8fc",
    heading: "#172b4d",
  },
  {
    id: "emerald",
    label: "Modern Emerald",
    description: "Fresh, growth",
    primary: "#28785b",
    primaryHover: "#206047",
    tint: "#e8f4ee",
    canvas: "#f6f9f7",
    heading: "#19382f",
  },
  {
    id: "indigo",
    label: "Soft Indigo",
    description: "Creative, modern",
    primary: "#6554c0",
    primaryHover: "#5141a5",
    tint: "#f0edfc",
    canvas: "#f8f7fc",
    heading: "#292541",
  },
  {
    id: "teal",
    label: "Ocean Teal",
    description: "Clear, steady",
    primary: "#087c89",
    primaryHover: "#06636e",
    tint: "#edf7f8",
    canvas: "#f4f9fa",
    heading: "#193a43",
  },
  {
    id: "slate",
    label: "Executive Slate",
    description: "Neutral, understated",
    primary: "#475569",
    primaryHover: "#334155",
    tint: "#e9edf2",
    canvas: "#f6f8fa",
    heading: "#1e293b",
  },
  {
    id: "terracotta",
    label: "Warm Terracotta",
    description: "Warm, welcoming",
    primary: "#a6533a",
    primaryHover: "#87422e",
    tint: "#f8ede6",
    canvas: "#fcf9f6",
    heading: "#432c25",
  },
];

export const DEFAULT_THEME_PALETTE: ThemePaletteId = "edge";

/** DomainSetting code for the organisation theme (added beside the accent). */
export const THEME_PALETTE_SETTING_CODE = "ui.theme_palette";

/**
 * Largest RGB distance at which an existing brand accent counts as "close
 * enough" to a palette. Further away, the accent is kept as a custom theme.
 */
export const NEAREST_PALETTE_MAX_DISTANCE = 56;

export function isThemePaletteId(value: unknown): value is ThemePaletteId {
  return (
    typeof value === "string" &&
    (THEME_PALETTE_IDS as readonly string[]).includes(value)
  );
}

export function getThemePalette(id: ThemePaletteId): ThemePalette {
  return THEME_PALETTES.find((palette) => palette.id === id)!;
}

function rgbDistance(a: string, b: string): number {
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  if (!left || !right) return Number.POSITIVE_INFINITY;
  return Math.sqrt(
    (left.r - right.r) ** 2 + (left.g - right.g) ** 2 + (left.b - right.b) ** 2,
  );
}

/** Closest palette to a hex colour, with its RGB distance. */
export function nearestThemePalette(hex: string): {
  id: ThemePaletteId;
  distance: number;
} {
  let best: { id: ThemePaletteId; distance: number } = {
    id: DEFAULT_THEME_PALETTE,
    distance: Number.POSITIVE_INFINITY,
  };
  for (const palette of THEME_PALETTES) {
    const distance = rgbDistance(hex, palette.primary);
    if (distance < best.distance) {
      best = { id: palette.id, distance };
    }
  }
  return best;
}

export type OrgTheme = {
  palette: OrgThemePalette;
  /** Accent used by the "custom" palette (the stored brand accent). */
  customHex: string | null;
  /**
   * Where the value came from:
   * - `setting`: the organisation picked it in Settings → Appearance
   * - `brand-accent`: mapped from the existing brand accent (nothing stored)
   * - `default`: neither setting exists
   */
  source: "setting" | "brand-accent" | "default";
};

export const DEFAULT_ORG_THEME: OrgTheme = {
  palette: DEFAULT_THEME_PALETTE,
  customHex: null,
  source: "default",
};

/** Parses the stored `ui.theme_palette` JSON (`{ palette }`). */
export function parseThemePaletteSetting(
  value: unknown,
): OrgThemePalette | null {
  const raw =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "palette" in value
        ? (value as { palette: unknown }).palette
        : null;
  if (raw === "custom") return "custom";
  return isThemePaletteId(raw) ? raw : null;
}

/**
 * Resolves the organisation theme from the two settings, read-only:
 * the stored theme wins; otherwise an existing brand accent is mapped to
 * the nearest palette (or kept as "custom"); otherwise EdgeConnect Violet.
 * Nothing is written — the brand accent row is never changed.
 */
export function resolveOrgTheme(input: {
  themeSetting?: unknown;
  /** Raw `ui.brand_accent` value, `undefined` when no row exists. */
  brandAccentSetting?: unknown;
}): OrgTheme {
  const hasAccent =
    input.brandAccentSetting !== undefined && input.brandAccentSetting !== null;
  const accentHex = hasAccent
    ? parseBrandAccentSetting(input.brandAccentSetting)
    : null;

  const stored = parseThemePaletteSetting(input.themeSetting);
  if (stored) {
    if (stored === "custom") {
      // Custom needs an accent; fall back to the default palette without one.
      return accentHex
        ? { palette: "custom", customHex: accentHex, source: "setting" }
        : { ...DEFAULT_ORG_THEME, source: "setting" };
    }
    return { palette: stored, customHex: accentHex, source: "setting" };
  }

  if (accentHex) {
    const nearest = nearestThemePalette(accentHex);
    return nearest.distance <= NEAREST_PALETTE_MAX_DISTANCE
      ? { palette: nearest.id, customHex: accentHex, source: "brand-accent" }
      : { palette: "custom", customHex: accentHex, source: "brand-accent" };
  }

  return DEFAULT_ORG_THEME;
}

function mixHex(hex: string, pct: number, toward: "#000000" | "#ffffff") {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const t = toward === "#000000" ? 0 : 255;
  const f = (c: number) => Math.round(c + (t - c) * pct);
  const h = (v: number) => v.toString(16).padStart(2, "0");
  return `#${h(f(rgb.r))}${h(f(rgb.g))}${h(f(rgb.b))}`;
}

/** Palette token values for a custom accent (derived like the presets). */
export function customPaletteTokens(hex: string): Record<string, string> {
  const primary = normalizeHex(hex) ?? getThemePalette(DEFAULT_THEME_PALETTE).primary;
  return {
    "--palette-primary": primary,
    "--palette-primary-hover": mixHex(primary, 0.18, "#000000"),
    "--palette-tint": mixHex(primary, 0.9, "#ffffff"),
    "--palette-canvas": mixHex(primary, 0.97, "#ffffff"),
    "--palette-heading": mixHex(primary, 0.72, "#000000"),
  };
}

