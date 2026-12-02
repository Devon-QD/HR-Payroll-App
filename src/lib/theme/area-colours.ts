import { hexToRgb, normalizeHex, rgbToHex } from "@/src/lib/color/hsv";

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
 * Defaults: teal-blue, emerald and indigo-violet. Each passes AA (4.5:1)
 * with white text, so band titles and white button labels stay readable,
 * and as text on white (links, active tabs). Mirrored in app/globals.css.
 */
export const DEFAULT_AREA_COLOURS: Record<AppArea, string> = {
  hr: "#0b6b8a",
  payroll: "#0f7a55",
  assets: "#5b4bc4",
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
    if (hex) colours[area] = hex;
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

/**
 * CSS for colours that differ from the defaults in globals.css. Returns an
 * empty string when everything is the default (nothing to override).
 */
export function areaColoursCss(settings: AreaColours): string {
  const vars: Record<string, string> = {};
  for (const area of APP_AREAS) {
    if (settings.colours[area] !== DEFAULT_AREA_COLOURS[area]) {
      Object.assign(vars, areaCssVars(area, settings.colours[area]));
    }
  }
  const entries = Object.entries(vars);
  if (entries.length === 0) return "";
  return `:root {\n  ${entries.map(([k, v]) => `${k}: ${v};`).join("\n  ")}\n}`;
}
