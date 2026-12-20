import { hexToRgb, normalizeHex, rgbToHex } from "@/src/lib/color/hsv";
import { hexToOklch, hueDistance, isNearGrey, oklchToHex } from "@/src/lib/color/oklch";

/**
 * Area colours (round 5). Each work area gets its own accent on top of the
 * organisation theme, applied automatically from the route:
 *
 * - `hr`       People, employees, leave, contracts, structure, documents,
 *              onboarding and the HR parts of My Profile
 * - `payroll`  Payroll, pay runs, payslips, Board members, payments and
 *              payroll reports
 * - `assets`   Assets, asset reports and Settings / administration
 *
 * Messages, notifications, the inbox and the dashboard keep the
 * organisation theme. The organisation theme stays the base everywhere
 * (canvas, sidebar, headings); the area accent replaces `--primary` and
 * `--tint` inside the page so bands, active tabs, chips and primary
 * buttons follow the area.
 *
 * Stored in its own DomainSetting row (`ui.area_colours`); nothing else is
 * read or written. With no row, area colours are on with the defaults.
 */

export const APP_AREAS = ["hr", "payroll", "assets"] as const;
export type AppArea = (typeof APP_AREAS)[number];

export const AREA_LABELS: Record<AppArea, string> = {
  hr: "HR / People",
  payroll: "Payroll & Finance",
  assets: "Assets & Settings",
};

export const AREA_DESCRIPTIONS: Record<AppArea, string> = {
  hr: "People, leave, contracts, documents, structure and My Profile",
  payroll: "Payroll, pay runs, payslips, Board members and payroll reports",
  assets: "Assets, asset reports and Settings",
};

/**
 * Defaults: teal-blue, deep teal and indigo-violet. Each passes AA (4.5:1)
 * with white text, so band titles and white button labels stay readable,
 * and as text on white (links, active tabs). Mirrored in app/globals.css.
 *
 * Payroll was emerald (#0f7a55, OKLCH hue 163) until v0.216.0: six degrees
 * from the success green (#1b7449, hue 157), so every Payroll button read
 * as "approved". Deep teal (hue 198) sits 41° from success, 29° from HR
 * and well away from info blue, warning amber and danger red.
 */
export const DEFAULT_AREA_COLOURS: Record<AppArea, string> = {
  hr: "#0b6b8a",
  payroll: "#006d70",
  assets: "#5b4bc4",
};

/**
 * Earlier defaults. A saved setting that still holds one of these was saved
 * unchanged from the defaults, so it is shown as today's default. The row
 * itself is never rewritten.
 */
const RETIRED_AREA_DEFAULTS: Partial<Record<AppArea, readonly string[]>> = {
  payroll: ["#0f7a55"],
};

export const AREA_COLOURS_SETTING_CODE = "ui.area_colours";

export type AreaColours = {
  enabled: boolean;
  colours: Record<AppArea, string>;
  /** `setting` when the organisation saved it, `default` otherwise. */
  source: "setting" | "default";
};

export const DEFAULT_AREA_SETTINGS: AreaColours = {
  enabled: true,
  colours: { ...DEFAULT_AREA_COLOURS },
  source: "default",
};

export function isAppArea(value: unknown): value is AppArea {
  return typeof value === "string" && (APP_AREAS as readonly string[]).includes(value);
}

/** Parses the stored `{ enabled, hr, payroll, assets }` JSON (lenient). */
export function parseAreaColoursSetting(value: unknown): AreaColours {
  if (!value || typeof value !== "object") {
    return DEFAULT_AREA_SETTINGS;
  }
  const raw = value as Record<string, unknown>;
  const colours = { ...DEFAULT_AREA_COLOURS };
  for (const area of APP_AREAS) {
    const hex = typeof raw[area] === "string" ? normalizeHex(raw[area] as string) : null;
    if (hex) colours[area] = RETIRED_AREA_DEFAULTS[area]?.includes(hex) ? DEFAULT_AREA_COLOURS[area] : hex;
  }
  return {
    enabled: raw.enabled !== false,
    colours,
    source: "setting",
  };
}

// ── Contrast (WCAG 2.x) ────────────────────────────────────────────────

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function mix(hex: string, toward: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(toward);
  if (!a || !b) return hex;
  return rgbToHex(
    a.r + (b.r - a.r) * amount,
    a.g + (b.g - a.g) * amount,
    a.b + (b.b - a.b) * amount,
  );
}

/** AA for normal text. */
export const AREA_MIN_CONTRAST = 4.5;

/**
 * Darkens a colour in small steps until white text on it (and it, as text
 * on white) reaches AA. Colours that already pass are returned unchanged.
 */
export function ensureAreaContrast(hex: string): { hex: string; adjusted: boolean } {
  const start = normalizeHex(hex);
  if (!start) return { hex: DEFAULT_AREA_COLOURS.hr, adjusted: true };
  let current = start;
  for (let step = 0; step < 40 && contrastRatio(current, "#ffffff") < AREA_MIN_CONTRAST; step += 1) {
    current = mix(current, "#000000", 0.04);
  }
  return { hex: current, adjusted: current !== start };
}

export type AreaTokens = {
  accent: string;
  hover: string;
  tint: string;
  foreground: string;
  /** True when the picked colour was darkened for contrast. */
  adjusted: boolean;
};

/** Accent, hover, tint and text colour for one area (all AA-safe). */
export function areaTokens(hex: string): AreaTokens {
  const { hex: accent, adjusted } = ensureAreaContrast(hex);
  return {
    accent,
    hover: mix(accent, "#000000", 0.16),
    tint: mix(accent, "#ffffff", 0.9),
    foreground: "#ffffff",
    adjusted,
  };
}

/** `--area-<id>-*` custom properties for one area. */
export function areaCssVars(area: AppArea, hex: string): Record<string, string> {
  const tokens = areaTokens(hex);
  return {
    [`--area-${area}-accent`]: tokens.accent,
    [`--area-${area}-hover`]: tokens.hover,
    [`--area-${area}-tint`]: tokens.tint,
    [`--area-${area}-foreground`]: tokens.foreground,
  };
}

// ── Matched colours (owner decision, 3 Dec 2026) ──────────────────────
//
// The frame (sidebar, top bar, canvas) is neutral. Area colours keep the
// hue the organisation picked but share one lightness and strength, taken
// from the organisation colour, so the brand and every area look like one
// family. Stored choices are never rewritten: matching happens on display.

/** Hue used when a picked colour is too grey to have one (e.g. near-black). */
export const DEFAULT_AREA_HUES: Record<AppArea, number> = { hr: 235, payroll: 198, assets: 290 };

export type AreaFamily = { l: number; c: number };

/** Lightness and strength every area shares, from the organisation colour. */
export function areaFamily(brandHex: string | null | undefined): AreaFamily {
  const brand = brandHex ? hexToOklch(brandHex) : null;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    l: clamp(brand?.l ?? 0.5, 0.44, 0.52),
    c: brand && brand.c >= 0.03 ? clamp(brand.c, 0.09, 0.13) : 0.1,
  };
}

/** The picked colour, toned to the family (same hue, shared lightness/strength). */
export function matchAreaColour(hex: string, area: AppArea, brandHex: string | null | undefined): string {
  const family = areaFamily(brandHex);
  const picked = normalizeHex(hex);
  const hue = !picked || isNearGrey(picked) ? DEFAULT_AREA_HUES[area] : hexToOklch(picked)!.h;
  return ensureAreaContrast(oklchToHex({ l: family.l, c: family.c, h: hue })).hex;
}

/** Areas whose hues are so close they would be hard to tell apart. */
export function closeAreaHues(colours: Record<AppArea, string>): [AppArea, AppArea][] {
  const hueOf = (area: AppArea) =>
    isNearGrey(colours[area]) ? DEFAULT_AREA_HUES[area] : (hexToOklch(colours[area])?.h ?? DEFAULT_AREA_HUES[area]);
  const pairs: [AppArea, AppArea][] = [];
  for (let i = 0; i < APP_AREAS.length; i += 1) {
    for (let j = i + 1; j < APP_AREAS.length; j += 1) {
      if (hueDistance(hueOf(APP_AREAS[i]!), hueOf(APP_AREAS[j]!)) < 25) pairs.push([APP_AREAS[i]!, APP_AREAS[j]!]);
    }
  }
  return pairs;
}

/**
 * CSS for the area colours. With the organisation colour, every area is
 * matched to its family (always emitted). Without it, only colours that
 * differ from the defaults in globals.css are emitted.
 */
export function areaColoursCss(settings: AreaColours, brandHex?: string | null): string {
  const vars: Record<string, string> = {};
  for (const area of APP_AREAS) {
    if (brandHex) {
      Object.assign(vars, areaCssVars(area, matchAreaColour(settings.colours[area], area, brandHex)));
    } else if (settings.colours[area] !== DEFAULT_AREA_COLOURS[area]) {
      Object.assign(vars, areaCssVars(area, settings.colours[area]));
    }
  }
  const entries = Object.entries(vars);
  if (entries.length === 0) return "";
  return `:root {\n  ${entries.map(([k, v]) => `${k}: ${v};`).join("\n  ")}\n}`;
}
