import { describe, expect, it } from "vitest";

import {
  ASSETS_RETAINED_NOTES_PREFIX,
  employeeAssetsReturnHref,
  hasOffboardingAssetExceptionReason,
  mergeAssetExceptionIntoOffboardingNotes,
  offboardingOpenWithAssetsBlockMessage,
  openCustodyOffboardingBlockMessage,
  requiresOffboardingAssetException,
  shouldBlockOffboardingReturnAssets,
} from "@/src/modules/assets/lib/employee-open-custody-policy";

describe("offboarding open-custody gate (A1-06)", () => {
  it("hard-blocks RETURN_ASSETS when any assets remain assigned", () => {
    expect(shouldBlockOffboardingReturnAssets(0)).toBe(false);
    expect(shouldBlockOffboardingReturnAssets(1)).toBe(true);
    expect(shouldBlockOffboardingReturnAssets(3)).toBe(true);
  });

  it("deep-links to the employee assets tab in the block message", () => {
    const href = employeeAssetsReturnHref("emp-9");
    expect(href).toBe("/people/employees/emp-9/assets");

    const message = openCustodyOffboardingBlockMessage({
      employeeId: "emp-9",
      openCount: 2,
    });
    expect(message).toContain("2 assets");
    expect(message).toContain(href);
  });

  it("uses singular copy for one open asset", () => {
    expect(
      openCustodyOffboardingBlockMessage({
        employeeId: "emp-1",
        openCount: 1,
      }),
    ).toContain("1 asset remains assigned");
  });
});

describe("start-offboarding asset exception gate", () => {
  it("requires an exception reason only when assetCount > 0", () => {
    expect(requiresOffboardingAssetException(0)).toBe(false);
    expect(requiresOffboardingAssetException(1)).toBe(true);
    expect(requiresOffboardingAssetException(4)).toBe(true);
  });

  it("treats blank/whitespace assetExceptionReason as missing", () => {
    expect(hasOffboardingAssetExceptionReason(null)).toBe(false);
    expect(hasOffboardingAssetExceptionReason(undefined)).toBe(false);
    expect(hasOffboardingAssetExceptionReason("")).toBe(false);
    expect(hasOffboardingAssetExceptionReason("   ")).toBe(false);
    expect(hasOffboardingAssetExceptionReason("Kept laptop for handoff")).toBe(
      true,
    );
  });

  it("rejects start-offboarding without exception when assets assigned", () => {
    const openCount = 2;
    const assetExceptionReason = "";
    const blocked =
      requiresOffboardingAssetException(openCount) &&
      !hasOffboardingAssetExceptionReason(assetExceptionReason);
    expect(blocked).toBe(true);
    expect(offboardingOpenWithAssetsBlockMessage(openCount)).toContain(
      "2 assets remain assigned",
    );
    expect(offboardingOpenWithAssetsBlockMessage(openCount)).toContain(
      "asset exception reason",
    );
  });

  it("allows start-offboarding with exception when assets assigned", () => {
    const openCount = 1;
    const assetExceptionReason = "Remote worker keeps monitor";
    const blocked =
      requiresOffboardingAssetException(openCount) &&
      !hasOffboardingAssetExceptionReason(assetExceptionReason);
    expect(blocked).toBe(false);
    expect(offboardingOpenWithAssetsBlockMessage(1)).toContain(
      "1 asset remains assigned",
    );
  });

  it("allows start-offboarding with no assets and no exception", () => {
    const openCount = 0;
    const blocked =
      requiresOffboardingAssetException(openCount) &&
      !hasOffboardingAssetExceptionReason(null);
    expect(blocked).toBe(false);
  });

  it("persists exception on notes with Assets retained prefix", () => {
    expect(
      mergeAssetExceptionIntoOffboardingNotes({
        notes: null,
        assetExceptionReason: "Loan until project end",
      }),
    ).toBe(`${ASSETS_RETAINED_NOTES_PREFIX} Loan until project end`);

    expect(
      mergeAssetExceptionIntoOffboardingNotes({
        notes: "Voluntary resignation",
        assetExceptionReason: "Kit stays with team",
      }),
    ).toBe(
      `${ASSETS_RETAINED_NOTES_PREFIX} Kit stays with team\nVoluntary resignation`,
    );
  });

  it("does not double-prefix when notes already carry retained marker", () => {
    const existing = `${ASSETS_RETAINED_NOTES_PREFIX} Already noted`;
    expect(
      mergeAssetExceptionIntoOffboardingNotes({
        notes: existing,
        assetExceptionReason: "Another reason",
      }),
    ).toBe(existing);
  });

  it("leaves notes unchanged when exception is empty", () => {
    expect(
      mergeAssetExceptionIntoOffboardingNotes({
        notes: "Just notes",
        assetExceptionReason: "  ",
      }),
    ).toBe("Just notes");
    expect(
      mergeAssetExceptionIntoOffboardingNotes({
        notes: null,
        assetExceptionReason: null,
      }),
    ).toBeNull();
  });
});
