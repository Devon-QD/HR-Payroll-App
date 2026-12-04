import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { appConfig } from "@/src/config/app.config";
import { productAttribution, productBrand, productCopyright, productCopyrightYear } from "@/src/config/brand";
import { getThemePalette, DEFAULT_THEME_PALETTE } from "@/src/lib/theme/palettes";
import { wrapSystemEmailHtml } from "@/src/modules/notifications/services/render-email-template";

describe("EdgeConnect product brand", () => {
  it("names the product and company exactly", () => {
    expect(productBrand.name).toBe("EdgeConnect");
    expect(productAttribution).toBe("A product of Inverted Edge Solutions Limited");
    expect(productBrand.companyUrl).toBe("https://inverted-edge.com/");
    expect(appConfig.displayName).toBe("EdgeConnect");
    expect(appConfig.copyrightHolder).toBe("Inverted Edge Solutions Limited");
  });

  it("takes the copyright year from the clock", () => {
    expect(productCopyright(new Date("2031-03-01T12:00:00Z"))).toBe("© 2031 Inverted Edge Solutions Limited");
    expect(productCopyrightYear(new Date("2027-06-01T12:00:00Z"))).toBe("© 2027");
  });

  it("uses the brand violet as the default accent, in CSS too", () => {
    expect(getThemePalette(DEFAULT_THEME_PALETTE).primary).toBe(productBrand.violet);
    const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    expect(css).toContain(`--brand-violet: ${productBrand.violet};`);
    expect(css).toMatch(/--brand-wordmark: #[0-9a-f]{6};[\s\S]*html\.dark[\s\S]*--brand-wordmark: #[0-9a-f]{6};/);
  });

  it("serves the logo from /public and the favicon from the same file", () => {
    const root = path.resolve(__dirname, "../..");
    const mark = readFileSync(path.join(root, "public", productBrand.markSrc), "utf8");
    expect(readFileSync(path.join(root, "app/icon.svg"), "utf8")).toBe(mark);
    // The placeholder flag must match the file, so the stand-in is never shipped by mistake.
    expect(mark.includes("PLACEHOLDER")).toBe(productBrand.markIsPlaceholder);
  });
});

describe("system emails", () => {
  it("keep the organisation name and add the EdgeConnect footer", () => {
    const html = wrapSystemEmailHtml({ heading: "Hello", bodyHtml: "<p>Hi</p>", brandName: "TURHC" });
    expect(html).toContain("This is an automated message from TURHC.");
    expect(html).toContain("Sent with <strong");
    expect(html).toContain(">EdgeConnect</strong>");
    expect(html).toContain('href="https://inverted-edge.com/"');
    expect(html).toContain(`© ${new Date().getFullYear()}`);
  });

  it("fall back to the product name without an organisation", () => {
    const html = wrapSystemEmailHtml({ heading: "Hello", bodyHtml: "", brandName: " " });
    expect(html).toContain("This is an automated message from EdgeConnect.");
  });
});
