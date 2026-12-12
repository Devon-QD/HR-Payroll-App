import { describe, expect, it } from "vitest";

import { signInHeading } from "@/src/modules/auth/lib/sign-in-heading";

describe("signInHeading", () => {
  it("names the organisation", () => {
    expect(signInHeading("TURHC")).toBe("Sign in to TURHC");
    expect(signInHeading("  Tobago Regional  ")).toBe("Sign in to Tobago Regional");
  });

  it("stays generic when the organisation name is still the placeholder", () => {
    expect(signInHeading("")).toBe("Sign in");
    expect(signInHeading("   ")).toBe("Sign in");
    expect(signInHeading("Organization")).toBe("Sign in");
    expect(signInHeading("Org")).toBe("Sign in");
    expect(signInHeading(null)).toBe("Sign in");
  });
});
