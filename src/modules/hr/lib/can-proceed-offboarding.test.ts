import { describe, expect, it } from "vitest";

import { canProceedOffboarding } from "@/src/modules/hr/lib/can-proceed-offboarding";

describe("canProceedOffboarding", () => {
  it("blocks when offboarding reason is missing", () => {
    expect(
      canProceedOffboarding({
        assetCount: 0,
        reason: "",
        assetExceptionReason: null,
      }),
    ).toBe(false);
    expect(
      canProceedOffboarding({
        assetCount: 0,
        reason: "   ",
        assetExceptionReason: null,
      }),
    ).toBe(false);
  });

  it("allows proceed with reason and no assigned assets", () => {
    expect(
      canProceedOffboarding({
        assetCount: 0,
        reason: "RESIGNATION",
        assetExceptionReason: null,
      }),
    ).toBe(true);
    expect(
      canProceedOffboarding({
        assetCount: 0,
        reason: "RESIGNATION",
        assetExceptionReason: "",
      }),
    ).toBe(true);
  });

  it("requires asset exception reason when assets are assigned", () => {
    expect(
      canProceedOffboarding({
        assetCount: 2,
        reason: "RESIGNATION",
        assetExceptionReason: null,
      }),
    ).toBe(false);
    expect(
      canProceedOffboarding({
        assetCount: 1,
        reason: "TERMINATION",
        assetExceptionReason: "   ",
      }),
    ).toBe(false);
    expect(
      canProceedOffboarding({
        assetCount: 1,
        reason: "TERMINATION",
        assetExceptionReason: "Laptop retained for investigation",
      }),
    ).toBe(true);
  });
});
