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
  "iris",
  "cobalt",
  "navy",
  "teal",
  "harbour",
  "pine",
  "plum",
  "rosewood",
  "terracotta",
  "graphite",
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
  /**
   * Primary action colour (default and link buttons) when the hero colour
   * sits too close to the danger red for "Save" and "Delete" to differ at a
   * glance. Bands, tint and highlights keep the hero colour. Mirrored as
   * `--palette-action(-hover)` in globals.css; absent means buttons use
   * the primary.
   */
  action?: string;
  actionHover?: string;
  tint: string;
  canvas: string;
  heading: string;
};

/*
 * The themes (owner decision, 10 Dec 2026; Harbour Teal added 16 Dec 2026;
 * redrawn 17 Dec 2026). Warm Terracotta and Harbour Teal are kept as they
 * are. The other eight were redrawn the way paint makers build room schemes:
 * one muted, slightly greyed hero colour, a near-white neutral of the same
 * undertone for the page (canvas), a pale wash of the hero (tint) and a deep
 * shade of it for headings, so nothing on the page looks saturated or loud.
 * Ids are unchanged, so saved settings keep working. Every primary takes
 * white text at AA, and none sits near the warning amber or the error red.
 */
export const THEME_PALETTES: readonly ThemePalette[] = [
  {
    id: "iris",
    label: "Dusty Iris",
    description: "Default · muted violet on a soft lilac grey",
    primary: "#5a4f96",
    primaryHover: "#463d7a",
    tint: "#eeecf5",
    canvas: "#f7f6f9",
    heading: "#27233a",
  },
  {
    id: "cobalt",
    label: "Denim Blue",
    description: "Calm, trustworthy · on a cool linen grey",
    primary: "#3b5b8f",
    primaryHover: "#2d4771",
    tint: "#e8eef5",
    canvas: "#f5f7f9",
    heading: "#1c2a3e",
  },
  {
    id: "navy",
    label: "Naval Navy",
    description: "Formal, executive · on a warm white",
    primary: "#2c3e5c",
    primaryHover: "#212f46",
    tint: "#e6e9ef",
    canvas: "#f6f6f4",
    heading: "#19222f",
  },
  {
    id: "teal",
    label: "Peacock Teal",
    description: "Deep, steady · on a sea-salt grey",
    primary: "#1e6461",
    primaryHover: "#174d4b",
    tint: "#e6f1ef",
    canvas: "#f4f7f6",
    heading: "#16302e",
  },
  {
    // The Home mock-ups' palette (16 Dec 2026): a softer teal on cool grey.
    id: "harbour",
    label: "Harbour Teal",
    description: "Calm, cool grey",
    primary: "#247985",
    primaryHover: "#165963",
    tint: "#ecf5f6",
    canvas: "#f4f6f8",
    heading: "#24333e",
  },
  {
    id: "pine",
    label: "Sage Green",
    description: "Grounded, natural · on a soft putty",
    primary: "#4f6b50",
    primaryHover: "#3d543e",
    tint: "#ebf0ea",
    canvas: "#f6f7f4",
    heading: "#1f2b20",
  },
  {
    id: "plum",
    label: "Mulberry",
    description: "Refined, distinctive · on a pale heather",
    primary: "#6b4560",
    primaryHover: "#55364c",
    tint: "#f2ecf0",
    canvas: "#f9f7f8",
    heading: "#2c1d28",
  },
  {
    id: "rosewood",
    label: "Rosewood",
    description: "Warm, confident · on a blush white",
    primary: "#8c4256",
    primaryHover: "#713444",
    // Deep wine: rose stays in bands and tint, buttons stay clear of red.
    action: "#6a3750",
    actionHover: "#562d41",
    tint: "#f5eaed",
    canvas: "#fbf8f8",
    heading: "#3a1c25",
  },
  {
    id: "terracotta",
    label: "Warm Terracotta",
    description: "Warm, welcoming",
    primary: "#a6533a",
    primaryHover: "#87422e",
    // Deep umber: terracotta stays in bands and tint, buttons stay clear of red.
    action: "#60432b",
    actionHover: "#4e3623",
    tint: "#f8ede6",
    canvas: "#fcf9f6",
    heading: "#432c25",
  },
  {
    id: "graphite",
    label: "Iron Ore",
    description: "Neutral, sleek · warm charcoal on greige",
    primary: "#4a4846",
    primaryHover: "#373634",
    tint: "#ecebe9",
    canvas: "#f7f6f4",
    heading: "#201f1e",
  },
];

/**
 * Themes retired on 10 Dec 2026 and the new theme each one now shows as.
 * Stored settings are never rewritten; they are read through this map.
 */
export const RETIRED_THEME_PALETTES: Readonly<Record<string, ThemePaletteId>> = {
  edge: "iris",
  trust: "cobalt",
  emerald: "pine",
  indigo: "iris",
  slate: "graphite",
};

export const DEFAULT_THEME_PALETTE: ThemePaletteId = "iris";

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
  if (isThemePaletteId(raw)) return raw;
  return typeof raw === "string" ? (RETIRED_THEME_PALETTES[raw] ?? null) : null;
}

/**
 * Resolves the organisation theme from the two settings, read-only:
 * the stored theme wins; otherwise an existing brand accent is mapped to
 * the nearest palette (or kept as "custom"); otherwise Dusty Iris.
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

