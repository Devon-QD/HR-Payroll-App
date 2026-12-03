import { describe, expect, it } from "vitest";

import { organizationSetupCode } from "@/src/modules/admin/lib/organization-setup";

describe("organizationSetupCode", () => {
  it("uses initials for a multi-word name", () => {
    expect(organizationSetupCode("Acme Holdings Ltd")).toBe("AHL");
  });

  it("uses the word itself for a one-word name", () => {
    expect(organizationSetupCode("acme")).toBe("ACME");
    expect(organizationSetupCode("Supercalifragilistic")).toBe("SUPERCALIF");
  });

  it("ignores punctuation and pads very short codes", () => {
    expect(organizationSetupCode("A & B")).toBe("AB");
    expect(organizationSetupCode("X")).toBe("XORG");
    expect(organizationSetupCode("!!!")).toBe("ORG");
  });
});
