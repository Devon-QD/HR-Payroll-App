import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  customPaletteTokens,
  DEFAULT_ORG_THEME,
  nearestThemePalette,
  parseThemePaletteSetting,
  resolveOrgTheme,
  THEME_PALETTES,
} from "@/src/lib/theme/palettes";

const globalsCss = readFileSync(
  path.resolve(__dirname, "../../../app/globals.css"),
  "utf8",
);

function cssBlock(selector: string): string {
  const start = globalsCss.indexOf(`${selector} {`);
  expect(start, `missing ${selector} in globals.css`).toBeGreaterThanOrEqual(0);
  return globalsCss.slice(start, globalsCss.indexOf("}", start));
}

describe("organisation palettes", () => {
  it("has the ten themes, Dusty Iris (the default) first", () => {
    expect(THEME_PALETTES.map((palette) => palette.id)).toEqual([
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
    ]);
  });

  it("every primary takes white text at AA (4.5:1)", () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const palette of THEME_PALETTES) {
      const colours = [palette.primary, palette.primaryHover, palette.action, palette.actionHover];
      for (const colour of colours.filter((c): c is string => Boolean(c))) {
        expect(1.05 / (lum(colour) + 0.05), `${palette.id} ${colour}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("palette tokens stay in sync with globals.css", () => {
    for (const palette of THEME_PALETTES) {
      const block =
        palette.id === "iris"
          ? cssBlock(":root")
          : cssBlock(`[data-theme="${palette.id}"]`);
      expect(block).toContain(`--palette-primary: ${palette.primary};`);
      expect(block).toContain(
        `--palette-primary-hover: ${palette.primaryHover};`,
      );
      expect(block).toContain(`--palette-tint: ${palette.tint};`);
      expect(block).toContain(`--palette-canvas: ${palette.canvas};`);
      expect(block).toContain(`--palette-heading: ${palette.heading};`);
      if (palette.action) {
        expect(block).toContain(`--palette-action: ${palette.action};`);
        expect(block).toContain(`--palette-action-hover: ${palette.actionHover};`);
      } else {
        expect(block).not.toContain("--palette-action:");
      }
    }
  });

  it("collapses every motion token when motion is reduced (the Animations setting)", () => {
    const reduced = globalsCss.slice(
      globalsCss.indexOf(":root[data-reduce-motion] {"),
    );
    for (const token of [
      "hover",
      "menu",
      "modal-in",
      "modal-out",
      "drawer",
      "nav",
    ]) {
      expect(cssBlock(":root")).toMatch(new RegExp(`--motion-${token}: \\d+ms;`));
      expect(reduced).toContain(`--motion-${token}: 0ms;`);
    }
  });

  it("pins print documents to the pre-theme tokens and fonts", () => {
    const print = cssBlock("html:has([data-print-document])");
    expect(print).toContain("--palette-primary: #0f766e;");
    expect(print).toContain("--palette-canvas: #f3f4f6;");
    expect(print).toContain("--font-sans: var(--font-legacy-sans);");
  });
});

describe("resolveOrgTheme", () => {
  it("defaults to Dusty Iris with no settings", () => {
    expect(resolveOrgTheme({})).toEqual(DEFAULT_ORG_THEME);
    expect(DEFAULT_ORG_THEME.palette).toBe("iris");
  });

  it("keeps the two kept themes as they are", () => {
    expect(resolveOrgTheme({ themeSetting: { palette: "terracotta" } }).palette).toBe("terracotta");
    expect(resolveOrgTheme({ themeSetting: { palette: "teal" } }).palette).toBe("teal");
  });

  it("shows a retired theme as its nearest new one, without rewriting it", () => {
    expect(resolveOrgTheme({ themeSetting: { palette: "edge" } }).palette).toBe("iris");
    expect(resolveOrgTheme({ themeSetting: { palette: "trust" } }).palette).toBe("cobalt");
    expect(resolveOrgTheme({ themeSetting: { palette: "emerald" } }).palette).toBe("pine");
    expect(resolveOrgTheme({ themeSetting: { palette: "indigo" } }).palette).toBe("iris");
    expect(resolveOrgTheme({ themeSetting: { palette: "slate" } }).palette).toBe("graphite");
  });

  it("prefers the stored theme setting", () => {
    expect(
      resolveOrgTheme({
        themeSetting: { palette: "plum" },
        brandAccentSetting: { hex: "#047857" },
      }),
    ).toEqual({ palette: "plum", customHex: "#047857", source: "setting" });
  });

  it("maps an existing accent to the nearest palette without writing", () => {
    // A bright teal accent lands on Harbour Teal; a deep green one on Peacock Teal.
    expect(resolveOrgTheme({ brandAccentSetting: { hex: "#0a7f8c" } })).toEqual({
      palette: "harbour",
      customHex: "#0a7f8c",
      source: "brand-accent",
    });
    expect(
      resolveOrgTheme({ brandAccentSetting: { hex: "#047857" } }).palette,
    ).toBe("teal");
  });

  it("keeps a far-away accent as a custom theme", () => {
    expect(resolveOrgTheme({ brandAccentSetting: { hex: "#3f6212" } })).toEqual({
      palette: "custom",
      customHex: "#3f6212",
      source: "brand-accent",
    });
  });

  it("falls back to Dusty Iris when custom is stored without an accent", () => {
    expect(resolveOrgTheme({ themeSetting: { palette: "custom" } }).palette).toBe(
      "iris",
    );
  });

  it("ignores unknown stored values", () => {
    expect(parseThemePaletteSetting({ palette: "neon" })).toBeNull();
    expect(parseThemePaletteSetting("graphite")).toBe("graphite");
    expect(parseThemePaletteSetting("slate")).toBe("graphite");
    expect(resolveOrgTheme({ themeSetting: { palette: "neon" } })).toEqual(
      DEFAULT_ORG_THEME,
    );
  });
});

describe("palette helpers", () => {
  it("finds exact palette matches at distance 0", () => {
    for (const palette of THEME_PALETTES) {
      expect(nearestThemePalette(palette.primary)).toEqual({
        id: palette.id,
        distance: 0,
      });
    }
  });

  it("derives custom tokens from the accent", () => {
    const tokens = customPaletteTokens("#3f6212");
    expect(tokens["--palette-primary"]).toBe("#3f6212");
    expect(Object.keys(tokens)).toHaveLength(5);
  });
});
