import { describe, expect, it } from "vitest";

import { codeFromName, uniqueCode } from "@/src/modules/assets/lib/asset-category-code";
import { SETUP_CODE_PATTERN } from "@/src/modules/assets/lib/asset-fields";
import { STARTER_CATEGORIES, STARTER_GROUPS } from "@/src/modules/assets/lib/asset-groups";
import { findFieldTemplate } from "@/src/modules/assets/lib/asset-field-templates";

describe("codeFromName", () => {
  it("makes a valid code from any name", () => {
    expect(codeFromName("Copiers and scanners")).toBe("COPIERS_AND_SCANNERS");
    expect(codeFromName("3D printers")).toBe("C_3D_PRINTERS");
    expect(codeFromName("Café équipement")).toBe("CAFE_EQUIPEMENT");
    expect(codeFromName("!!")).toBe("CATEGORY");
    for (const name of ["A", "x", "Very long category name that goes on and on and on forever", "9"]) expect(codeFromName(name)).toMatch(SETUP_CODE_PATTERN);
  });
  it("adds a number when the code is taken", () => {
    expect(uniqueCode("PRINTERS", new Set(["PRINTERS", "PRINTERS_2"]))).toBe("PRINTERS_3");
    expect(uniqueCode("PRINTERS", new Set())).toBe("PRINTERS");
  });
});

describe("suggested categories", () => {
  const codes = STARTER_CATEGORIES.map((c) => c.code);
  it("have valid, unique codes", () => {
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(SETUP_CODE_PATTERN);
  });
  it("put every sub-category under a top-level one that comes first", () => {
    for (const [i, c] of STARTER_CATEGORIES.entries()) {
      if (!c.parentCode) {
        expect(c.legacyCategory).not.toBeNull();
        continue;
      }
      const parent = codes.indexOf(c.parentCode);
      expect(parent).toBeGreaterThanOrEqual(0);
      expect(parent).toBeLessThan(i);
      expect(c.legacyCategory).toBeNull();
    }
  });
  it("include printers and copiers, with the printer details", () => {
    for (const code of ["PRINTERS", "COPIERS"]) {
      const c = STARTER_CATEGORIES.find((x) => x.code === code)!;
      expect(c.parentCode).toBe("OFFICE_EQUIPMENT");
      expect(c.templateCode).toBe("PRINTER");
    }
  });
  it("name only known groups and templates", () => {
    const groups = new Set(STARTER_GROUPS.map((g) => g.code));
    for (const c of STARTER_CATEGORIES) {
      if (c.groupCode) expect(groups.has(c.groupCode)).toBe(true);
      if (c.templateCode) expect(findFieldTemplate(c.templateCode)).not.toBeNull();
    }
  });
});
