import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { appConfig } from "@/src/config/app.config";
import { environmentLabel, productAttribution, productBrand, productCopyright, productCopyrightYear } from "@/src/config/brand";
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

  it("marks non-production servers only", () => {
    expect(environmentLabel(undefined)).toBeNull();
    expect(environmentLabel("")).toBeNull();
    expect(environmentLabel("production")).toBeNull();
    expect(environmentLabel("staging")).toBe("Staging");
    expect(environmentLabel(" STAGING ")).toBe("Staging");
  });

  it("takes the copyright year from the clock", () => {
    expect(productCopyright(new Date("2031-03-01T12:00:00Z"))).toBe("© 2031 Inverted Edge Solutions Limited");
    expect(productCopyrightYear(new Date("2027-06-01T12:00:00Z"))).toBe("© 2027");
  });

  it("keeps the brand violet for the wordmark; Iris Violet is the default theme", () => {
    expect(DEFAULT_THEME_PALETTE).toBe("iris");
    expect(getThemePalette(DEFAULT_THEME_PALETTE).primary).toBe("#5b4bdb");
    const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    expect(css).toContain(`--brand-violet: ${productBrand.violet};`);
    expect(css).toMatch(/--brand-wordmark: #[0-9a-f]{6};[\s\S]*html\.dark[\s\S]*--brand-wordmark: #[0-9a-f]{6};/);
  });

  it("serves the original logo file, with icons built from it", () => {
    const root = path.resolve(__dirname, "../..");
    const mark = readFileSync(path.join(root, "public", productBrand.markSrc));
    expect(productBrand.markIsPlaceholder).toBe(false);
    // The owner's own file, byte for byte (never redrawn or re-encoded).
    expect(createHash("sha256").update(mark).digest("hex")).toBe(
      "1dd649f6da52b1a82b3f54bdddf6f37d3c3971be21a8c234a480ca7c6b574de5",
    );
    for (const icon of ["app/icon.png", "app/apple-icon.png", "app/favicon.ico"]) {
      expect(existsSync(path.join(root, icon)), icon).toBe(true);
    }
    expect(existsSync(path.join(root, "app/icon.svg"))).toBe(false);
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
