import { describe, expect, it } from "vitest";

import { REFERENCE_TYPE_TEMPLATES, parseRegistrySettings, capabilityOn, kindOn } from "@/src/modules/registry/lib/registry-rules";
import { LIBRARY_CATEGORIES, STARTER_PROFILES, STARTER_PROFILE_DETAILS, TYPE_LIBRARY, coerceProfile } from "@/src/modules/registry/lib/type-library";

describe("type library", () => {
  it("has unique, valid short codes covering every category", () => {
    const codes = TYPE_LIBRARY.map((row) => row.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
    for (const category of LIBRARY_CATEGORIES) expect(TYPE_LIBRARY.some((row) => row.category === category)).toBe(true);
    expect(TYPE_LIBRARY.length).toBeGreaterThanOrEqual(90);
  });

  it("keeps every earlier template under its code", () => {
    for (const template of REFERENCE_TYPE_TEMPLATES) {
      expect(TYPE_LIBRARY.find((row) => row.code === template.code)?.name).toBe(template.name);
    }
  });

  it("builds profiles only from library types, and Custom starts empty", () => {
    for (const profile of STARTER_PROFILES) {
      const codes = STARTER_PROFILE_DETAILS[profile].codes;
      expect(new Set(codes).size).toBe(codes.length);
      for (const code of codes) expect(TYPE_LIBRARY.some((row) => row.code === code)).toBe(true);
    }
    expect(STARTER_PROFILE_DETAILS.CUSTOM.codes).toEqual([]);
    // A small business sees no government types.
    expect(STARTER_PROFILE_DETAILS.SME.codes.some((code) => TYPE_LIBRARY.find((row) => row.code === code)?.category === "GOVERNMENT")).toBe(false);
    expect(coerceProfile("SME")).toBe("SME");
    expect(coerceProfile("nope")).toBeNull();
  });
});

describe("registry capability switches", () => {
  it("are all on unless listed as off, ignoring unknown names", () => {
    expect(parseRegistrySettings({ enabled: true }).off).toEqual([]);
    const settings = parseRegistrySettings({ enabled: true, off: ["meetings", "bogus", "actions"] });
    expect(settings.off).toEqual(["meetings", "actions"]);
    expect(capabilityOn(settings, "meetings")).toBe(false);
    expect(capabilityOn(settings, "correspondence")).toBe(true);
    expect(kindOn(settings, "DECISION")).toBe(false);
    expect(kindOn(settings, "SUBMISSION")).toBe(false);
    expect(kindOn(settings, "CORRESPONDENCE")).toBe(true);
    expect(kindOn(settings, "GENERAL")).toBe(true);
  });
});
