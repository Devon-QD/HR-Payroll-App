import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  APP_AREAS,
  AREA_MIN_CONTRAST,
  DEFAULT_AREA_COLOURS,
  DEFAULT_AREA_SETTINGS,
  areaColoursCss,
  areaFamily,
  areaTokens,
  closeAreaHues,
  matchAreaColour,
  contrastRatio,
  ensureAreaContrast,
  parseAreaColoursSetting,
} from "@/src/lib/theme/area-colours";
import { hexToOklch, hueDistance, oklchToHex } from "@/src/lib/color/oklch";
import { THEME_PALETTES } from "@/src/lib/theme/palettes";

const globalsCss = readFileSync(
  path.resolve(__dirname, "../../../app/globals.css"),
  "utf8",
);

describe("area colours", () => {
  it("defaults pass AA with white text and as text on white and on their tint", () => {
    for (const area of APP_AREAS) {
      const hex = DEFAULT_AREA_COLOURS[area];
      expect(contrastRatio(hex, "#ffffff")).toBeGreaterThanOrEqual(AREA_MIN_CONTRAST);
      const tokens = areaTokens(hex);
      expect(tokens.adjusted).toBe(false);
      expect(tokens.accent).toBe(hex);
      expect(contrastRatio(tokens.accent, tokens.tint)).toBeGreaterThanOrEqual(AREA_MIN_CONTRAST);
    }
  });

  it("globals.css defaults match the derived tokens", () => {
    for (const area of APP_AREAS) {
      const tokens = areaTokens(DEFAULT_AREA_COLOURS[area]);
      expect(globalsCss).toContain(`--area-${area}-accent: ${tokens.accent};`);
      expect(globalsCss).toContain(`--area-${area}-hover: ${tokens.hover};`);
      expect(globalsCss).toContain(`--area-${area}-tint: ${tokens.tint};`);
      expect(globalsCss).toContain(`--area-${area}-foreground: ${tokens.foreground};`);
    }
  });

  it("darkens a light pick until white text reaches AA", () => {
    for (const pick of ["#7fd3ff", "#ffe066", "#a7f3d0", "#ffffff"]) {
      const result = ensureAreaContrast(pick);
      expect(result.adjusted).toBe(true);
      expect(contrastRatio(result.hex, "#ffffff")).toBeGreaterThanOrEqual(AREA_MIN_CONTRAST);
    }
    expect(ensureAreaContrast("#1E3A8A")).toEqual({ hex: "#1e3a8a", adjusted: false });
  });

  it("works on top of every organisation theme (accent differs from the canvas)", () => {
    for (const palette of THEME_PALETTES) {
      for (const area of APP_AREAS) {
        expect(contrastRatio(DEFAULT_AREA_COLOURS[area], palette.canvas)).toBeGreaterThanOrEqual(
          AREA_MIN_CONTRAST,
        );
      }
    }
  });

  it("parses the stored setting leniently; no row means on with defaults", () => {
    expect(DEFAULT_AREA_SETTINGS.enabled).toBe(true);
    expect(parseAreaColoursSetting(null)).toEqual(DEFAULT_AREA_SETTINGS);
    expect(parseAreaColoursSetting({ enabled: false, hr: "#123456", payroll: "nope" })).toEqual({
      enabled: false,
      colours: { ...DEFAULT_AREA_COLOURS, hr: "#123456" },
      source: "setting",
    });
    expect(parseAreaColoursSetting({ assets: "#ABCDEF" }).enabled).toBe(true);
  });

  it("shows a saved copy of the old emerald Payroll default as today's default", () => {
    expect(parseAreaColoursSetting({ payroll: "#0F7A55" }).colours.payroll).toBe(DEFAULT_AREA_COLOURS.payroll);
    // A colour the organisation picked itself is kept.
    expect(parseAreaColoursSetting({ payroll: "#417e68" }).colours.payroll).toBe("#417e68");
  });

  it("keeps the Payroll default well away from the success green", () => {
    expect(hueDistance(hexToOklch(DEFAULT_AREA_COLOURS.payroll)!.h, hexToOklch("#1b7449")!.h)).toBeGreaterThanOrEqual(30);
    expect(closeAreaHues(DEFAULT_AREA_COLOURS)).toEqual([]);
  });

  it("emits CSS only for colours that differ from the defaults", () => {
    expect(areaColoursCss(DEFAULT_AREA_SETTINGS)).toBe("");
    const css = areaColoursCss({
      ...DEFAULT_AREA_SETTINGS,
      colours: { ...DEFAULT_AREA_COLOURS, payroll: "#1e3a8a" },
    });
    expect(css).toContain("--area-payroll-accent: #1e3a8a;");
    expect(css).not.toContain("--area-hr-");
  });

  it("only area-scoped rules remap --primary (the theme stays the base)", () => {
    const start = globalsCss.indexOf("Area colours (round 5)");
    const end = globalsCss.indexOf("Print documents (35 routes");
    const block = globalsCss.slice(start, end);
    expect(block).toContain('html[data-area-colours="on"] [data-area]:not([data-area="none"])');
    expect(block).toMatch(/--primary: var\(--area-accent\);/);
    // Never touches the org palette or headings.
    expect(block).not.toMatch(/--palette-[a-z-]+:/);
    expect(block).not.toMatch(/--heading:/);
  });
});

describe("matched area colours", () => {
  it("round-trips hex through OKLCH", () => {
    for (const hex of ["#2273bf", "#417e68", "#166534", "#5b4bc4"]) {
      const back = oklchToHex(hexToOklch(hex)!);
      const a = hexToOklch(hex)!;
      const b = hexToOklch(back)!;
      expect(Math.abs(a.l - b.l)).toBeLessThan(0.01);
      expect(hueDistance(a.h, b.h)).toBeLessThan(2);
    }
  });

  it("gives every area the same lightness and strength, keeping its hue (production colours)", () => {
    const brand = "#166534";
    const picked = { hr: "#2273bf", payroll: "#417e68", assets: "#252222" } as const;
    const family = areaFamily(brand);
    for (const area of APP_AREAS) {
      const matched = hexToOklch(matchAreaColour(picked[area], area, brand))!;
      expect(contrastRatio(matchAreaColour(picked[area], area, brand), "#ffffff")).toBeGreaterThanOrEqual(AREA_MIN_CONTRAST);
      expect(Math.abs(matched.l - family.l)).toBeLessThan(0.04);
    }
    // Blue People keeps its blue hue.
    expect(hueDistance(hexToOklch(matchAreaColour("#2273bf", "hr", brand))!.h, hexToOklch("#2273bf")!.h)).toBeLessThan(6);
    // Near-black Assets has no hue: it takes the default slate-violet.
    expect(hueDistance(hexToOklch(matchAreaColour("#252222", "assets", brand))!.h, 290)).toBeLessThan(8);
  });

  it("matches every built-in theme with AA contrast", () => {
    for (const palette of THEME_PALETTES) {
      for (const area of APP_AREAS) {
        const hex = matchAreaColour(DEFAULT_AREA_COLOURS[area], area, palette.primary);
        expect(contrastRatio(hex, "#ffffff")).toBeGreaterThanOrEqual(AREA_MIN_CONTRAST);
      }
    }
  });

  it("emits every area when the organisation colour is known", () => {
    const css = areaColoursCss(DEFAULT_AREA_SETTINGS, "#166534");
    for (const area of APP_AREAS) expect(css).toContain(`--area-${area}-accent`);
  });

  it("warns when two areas are nearly the same hue", () => {
    expect(closeAreaHues({ hr: "#2273bf", payroll: "#417e68", assets: "#5b4bc4" })).toEqual([]);
    expect(closeAreaHues({ hr: "#2273bf", payroll: "#2a6fc4", assets: "#5b4bc4" })).toEqual([["hr", "payroll"]]);
  });
});
