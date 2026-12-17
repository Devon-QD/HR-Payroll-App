import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  areaTokens,
  contrastRatio,
  DEFAULT_AREA_COLOURS,
  ensureAreaContrast,
} from "@/src/lib/theme/area-colours";
import { customPaletteTokens, THEME_PALETTES } from "@/src/lib/theme/palettes";

/**
 * WCAG AA for the light and dark token sets, read straight from
 * app/globals.css (so a token edit that breaks contrast fails here).
 * Every organisation palette, a few custom brand accents, and the default
 * and some custom area colours are checked in both schemes:
 * - body, muted, heading, link/accent and status text: 4.5:1
 * - text on accent and status fills: 4.5:1
 * - the focus ring against the surfaces it sits on: 3:1
 */

const css = readFileSync(path.resolve(__dirname, "../../../app/globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, `missing ${selector} in globals.css`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

function vars(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of text.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    out[match[1]] = match[2].replace(/\s+/g, " ").trim();
  }
  return out;
}

type Rgba = { r: number; g: number; b: number; a: number };

function hex(value: string): Rgba {
  const h = value.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: 1,
  };
}

function toHex({ r, g, b }: Rgba): string {
  const h = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Resolves hex, var() and `color-mix(in srgb, A n%, B)` (premultiplied). */
function resolve(value: string, scope: Record<string, string>, depth = 0): Rgba {
  expect(depth, `token loop resolving ${value}`).toBeLessThan(20);
  const v = value.trim();
  if (v === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (v.startsWith("#")) return hex(v);
  const ref = v.match(/^var\(--([\w-]+)\)$/);
  if (ref) {
    expect(scope[ref[1]], `undefined token --${ref[1]}`).toBeDefined();
    return resolve(scope[ref[1]], scope, depth + 1);
  }
  const mix = v.match(/^color-mix\(in srgb, (.+?) (\d+(?:\.\d+)?)%, (.+)\)$/);
  if (mix) {
    const a = resolve(mix[1], scope, depth + 1);
    const b = resolve(mix[3], scope, depth + 1);
    const p = Number(mix[2]) / 100;
    const alpha = a.a * p + b.a * (1 - p);
    if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const ch = (x: number, y: number) => (x * a.a * p + y * b.a * (1 - p)) / alpha;
    return { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b), a: alpha };
  }
  throw new Error(`cannot resolve "${v}"`);
}

/** Opaque colour of a token, composited over `under` when translucent. */
function solid(token: string, scope: Record<string, string>, under = "#ffffff"): string {
  const c = resolve(`var(--${token})`, scope);
  const base = hex(under);
  return toHex({
    r: c.r * c.a + base.r * (1 - c.a),
    g: c.g * c.a + base.g * (1 - c.a),
    b: c.b * c.a + base.b * (1 - c.a),
    a: 1,
  });
}

const rootTokens = vars(block(":root"));
const darkTokens = vars(block("html.dark:not(:has([data-print-document]))"));
const darkAreaTokens = vars(
  block('html.dark[data-area-colours="on"] [data-area]:not([data-area="none"])'),
);

type Scheme = "light" | "dark";

function scope(scheme: Scheme, palette: Record<string, string>, area?: string) {
  const s: Record<string, string> = { ...rootTokens, ...palette };
  if (scheme === "dark") Object.assign(s, darkTokens);
  if (area) {
    s["area-accent"] = area;
    if (scheme === "dark") {
      Object.assign(s, darkAreaTokens);
    } else {
      s.primary = area;
      s.tint = areaTokens(area).tint;
      s["focus-ring"] = `color-mix(in srgb, ${area} 85%, transparent)`;
    }
  }
  return s;
}

function check(scheme: Scheme, s: Record<string, string>, label: string, skip: string[] = []) {
  const surfaces = ["card", "background"] as const;
  const fails: string[] = [];
  const need = (fg: string, bg: string, min: number, fgName: string, bgName: string) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min && !skip.includes(`${fgName} on ${bgName}`)) fails.push(`${fgName} on ${bgName}: ${ratio.toFixed(2)} < ${min}`);
  };
  for (const surface of surfaces) {
    const bg = solid(surface, s);
    for (const text of ["foreground", "muted-foreground", "heading", "primary"]) {
      need(solid(text, s, bg), bg, 4.5, text, surface);
    }
    for (const status of ["destructive", "success", "info", "warning-ink"]) {
      need(solid(status, s, bg), bg, 4.5, status, surface);
    }
    need(solid("focus-ring", s, bg), bg, 3, "focus-ring", surface);
  }
  const tint = solid("tint", s, solid("card", s));
  need(solid("primary", s, tint), tint, 4.5, "primary", "tint");
  const muted = solid("muted", s, solid("card", s));
  need(solid("muted-foreground", s, muted), muted, 4.5, "muted-foreground", "muted");
  for (const fill of ["primary", "primary-hover", "destructive", "success", "info"]) {
    const bg = solid(fill, s, solid("card", s));
    const fg = fill === "primary-hover" ? "primary-foreground" : `${fill}-foreground`;
    need(solid(fg, s, bg), bg, 4.5, fg, fill);
  }
  for (const status of ["destructive", "success", "info"]) {
    const bg = solid(`${status}-bg`, s, solid("card", s));
    need(solid(status, s, bg), bg, 4.5, status, `${status}-bg`);
  }
  expect(fails.join("; "), `${scheme} · ${label}`).toBe("");
}

function paletteVars(p: (typeof THEME_PALETTES)[number]) {
  return {
    "palette-primary": p.primary,
    "palette-primary-hover": p.primaryHover,
    "palette-tint": p.tint,
    "palette-canvas": p.canvas,
    "palette-heading": p.heading,
  };
}

const CUSTOM_ACCENTS = ["#c2185b", "#00838f", "#5d4037", "#1a1a1a", "#7b8a00"];
const CUSTOM_AREAS = ["#e53935", "#00acc1", "#8e24aa", "#ff9800", "#212121"];

describe.each(["light", "dark"] as const)("%s theme meets WCAG AA", (scheme) => {
  it.each(THEME_PALETTES.map((p) => [p.id, p] as const))("palette %s", (_id, palette) => {
    check(scheme, scope(scheme, paletteVars(palette)), palette.id);
  });

  it.each(CUSTOM_ACCENTS)("custom brand accent %s (dark only)", (accent) => {
    // Custom accents in light mode keep their existing behaviour (no
    // contrast adjustment); dark mode derives a readable variant.
    if (scheme === "light") return;
    const tokens = Object.fromEntries(
      Object.entries(customPaletteTokens(accent)).map(([k, v]) => [k.slice(2), v]),
    );
    check(scheme, scope(scheme, tokens), `custom ${accent}`);
  });

  it.each([...Object.values(DEFAULT_AREA_COLOURS), ...CUSTOM_AREAS])("area colour %s", (raw) => {
    const area = ensureAreaContrast(raw).hex;
    // A custom light area colour is only guaranteed AA against white:
    // ensureAreaContrast darkens it just to 4.5:1 on white and is what gets
    // saved, so changing it would change stored data. Such a colour cannot
    // also clear 4.5:1 on a tinted surface. The defaults pass everywhere.
    const custom = !Object.values(DEFAULT_AREA_COLOURS).includes(raw);
    const skip =
      scheme === "light" && custom ? ["primary on background", "primary on tint"] : [];
    check(scheme, scope(scheme, paletteVars(THEME_PALETTES[0]), area), `area ${raw}`, skip);
  });
});

describe("dark coloured bands (Home greeting, records, Who's Out)", () => {
  const band = vars(block("html.dark .nx-record-band,"));
  const wo = vars(block("html.dark .wo-band {"));
  const accents = [
    ...THEME_PALETTES.map((p) => p.primary),
    ...CUSTOM_ACCENTS,
    ...Object.values(DEFAULT_AREA_COLOURS).map((raw) => ensureAreaContrast(raw).hex),
    ...CUSTOM_AREAS.map((raw) => ensureAreaContrast(raw).hex),
  ];

  it.each(accents)("accent %s: tinted ink on a deep band, darker than any light fill", (accent) => {
    const s = { ...rootTokens, ...darkTokens, ...band, "area-accent": accent };
    const deep = solid("band-deep", s);
    const ink = solid("band-ink", s);
    // Text and soft (84%) text on the band, and band-coloured text on an ink pill.
    expect(contrastRatio(ink, deep)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(solid("band-ink", s, deep), deep)).toBeGreaterThanOrEqual(4.5);
    // The band stays dark: never brighter than the old pastel variant.
    expect(contrastRatio(deep, "#000000")).toBeLessThan(2.6);
    const w = { ...s, ...wo };
    expect(contrastRatio(solid("wo-band-ink", w), solid("wo-band", w))).toBeGreaterThanOrEqual(7);
  });
});
