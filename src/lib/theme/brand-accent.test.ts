import { describe, expect, it } from "vitest";

import {
  brandAccentCssVars,
  DEFAULT_BRAND_ACCENT,
  parseBrandAccentSetting,
  resolveBrandAccentHex,
} from "@/src/lib/theme/brand-accent";

describe("brand accent", () => {
  it("defaults to frost teal", () => {
    expect(resolveBrandAccentHex(null)).toBe(DEFAULT_BRAND_ACCENT);
    expect(parseBrandAccentSetting(undefined)).toBe(DEFAULT_BRAND_ACCENT);
  });

  it("parses string and json shapes", () => {
    expect(parseBrandAccentSetting("#047857")).toBe("#047857");
    expect(parseBrandAccentSetting({ hex: "#0E7490" })).toBe("#0e7490");
    expect(parseBrandAccentSetting({ hex: "nope" })).toBe(DEFAULT_BRAND_ACCENT);
  });

  it("emits light primary + dark accent-only vars", () => {
    const vars = brandAccentCssVars("#047857");
    expect(vars.light["--primary"]).toBe("#047857");
    expect(vars.light["--org-sidebar-glow"]).toBe("#047857");
    expect(vars.dark["--primary"]).toBe("#047857");
    expect(vars.dark).not.toHaveProperty("--sidebar");
  });
});
