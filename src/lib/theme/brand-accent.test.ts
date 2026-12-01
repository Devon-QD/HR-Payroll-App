import { describe, expect, it } from "vitest";

import {
  DEFAULT_BRAND_ACCENT,
  legacyPrintAccentVars,
  parseBrandAccentSetting,
  resolveBrandAccentHex,
} from "@/src/lib/theme/brand-accent";

describe("brand accent (legacy, read-only)", () => {
  it("defaults to frost teal", () => {
    expect(resolveBrandAccentHex(null)).toBe(DEFAULT_BRAND_ACCENT);
    expect(parseBrandAccentSetting(undefined)).toBe(DEFAULT_BRAND_ACCENT);
  });

  it("parses string and json shapes", () => {
    expect(parseBrandAccentSetting("#047857")).toBe("#047857");
    expect(parseBrandAccentSetting({ hex: "#0E7490" })).toBe("#0e7490");
    expect(parseBrandAccentSetting({ hex: "nope" })).toBe(DEFAULT_BRAND_ACCENT);
  });

  it("keeps the old light-mode accent tokens for print documents", () => {
    const vars = legacyPrintAccentVars("#047857");
    expect(vars["--palette-primary"]).toBe("#047857");
    expect(vars["--ring"]).toBe("#047857");
    // Same 18% lift toward white the old OrgBranding used for --brand.
    expect(vars["--brand"]).toBe("#319075");
  });
});
