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
  it("has EdgeConnect Violet first, then the six palettes from the mock-up", () => {
    expect(THEME_PALETTES.map((palette) => palette.id)).toEqual([
      "edge",
      "trust",
      "emerald",
      "indigo",
      "teal",
      "slate",
      "terracotta",
    ]);
  });

  it("palette tokens stay in sync with globals.css", () => {
    for (const palette of THEME_PALETTES) {
      const block =
        palette.id === "edge"
          ? cssBlock(":root")
          : cssBlock(`[data-theme="${palette.id}"]`);
      expect(block).toContain(`--palette-primary: ${palette.primary};`);
      expect(block).toContain(
        `--palette-primary-hover: ${palette.primaryHover};`,
      );
      expect(block).toContain(`--palette-tint: ${palette.tint};`);
      expect(block).toContain(`--palette-canvas: ${palette.canvas};`);
      expect(block).toContain(`--palette-heading: ${palette.heading};`);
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
  it("defaults to EdgeConnect Violet with no settings", () => {
    expect(resolveOrgTheme({})).toEqual(DEFAULT_ORG_THEME);
    expect(DEFAULT_ORG_THEME.palette).toBe("edge");
  });

  it("keeps an organisation that chose Trust Blue on Trust Blue", () => {
    expect(resolveOrgTheme({ themeSetting: { palette: "trust" } }).palette).toBe("trust");
  });

  it("prefers the stored theme setting", () => {
    expect(
      resolveOrgTheme({
        themeSetting: { palette: "indigo" },
        brandAccentSetting: { hex: "#047857" },
      }),
    ).toEqual({ palette: "indigo", customHex: "#047857", source: "setting" });
  });

  it("maps an existing accent to the nearest palette without writing", () => {
    // The original default teal accent lands on Ocean Teal.
    expect(resolveOrgTheme({ brandAccentSetting: { hex: "#0f766e" } })).toEqual({
      palette: "teal",
      customHex: "#0f766e",
      source: "brand-accent",
    });
    expect(
      resolveOrgTheme({ brandAccentSetting: { hex: "#047857" } }).palette,
    ).toBe("emerald");
  });

  it("keeps a far-away accent as a custom theme", () => {
    expect(resolveOrgTheme({ brandAccentSetting: { hex: "#3f6212" } })).toEqual({
      palette: "custom",
      customHex: "#3f6212",
      source: "brand-accent",
    });
  });

  it("falls back to EdgeConnect Violet when custom is stored without an accent", () => {
    expect(resolveOrgTheme({ themeSetting: { palette: "custom" } }).palette).toBe(
      "edge",
    );
  });

  it("ignores unknown stored values", () => {
    expect(parseThemePaletteSetting({ palette: "neon" })).toBeNull();
    expect(parseThemePaletteSetting("slate")).toBe("slate");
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
