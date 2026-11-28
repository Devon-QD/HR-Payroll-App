import { describe, expect, it } from "vitest";

import {
  canAcknowledgeAssetReceipt,
  canMutateEssOwnAsset,
  canReportAssetDamage,
  isEssDamageCondition,
} from "@/src/modules/assets/lib/ess-asset-actions-policy";

describe("ESS asset actions policy (A3-06)", () => {
  const own = {
    hasProfileViewOwn: true,
    sessionEmployeeId: "e1",
    assetAssignedEmployeeId: "e1",
    openAssignmentEmployeeId: "e1",
  };

  it("allows mutate only for own open custody", () => {
    expect(canMutateEssOwnAsset(own)).toBe(true);
    expect(
      canMutateEssOwnAsset({ ...own, assetAssignedEmployeeId: "e2" }),
    ).toBe(false);
    expect(
      canMutateEssOwnAsset({ ...own, openAssignmentEmployeeId: "e2" }),
    ).toBe(false);
    expect(canMutateEssOwnAsset({ ...own, hasProfileViewOwn: false })).toBe(
      false,
    );
    expect(canMutateEssOwnAsset({ ...own, sessionEmployeeId: null })).toBe(
      false,
    );
  });

  it("allows acknowledge only when receipt not yet recorded", () => {
    expect(
      canAcknowledgeAssetReceipt({ ...own, receiptAcknowledgedAt: null }),
    ).toBe(true);
    expect(
      canAcknowledgeAssetReceipt({
        ...own,
        receiptAcknowledgedAt: "2026-11-27T12:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("blocks damage reports on disposed assets", () => {
    expect(canReportAssetDamage({ ...own, assetStatus: "ASSIGNED" })).toBe(
      true,
    );
    expect(canReportAssetDamage({ ...own, assetStatus: "IN_REPAIR" })).toBe(
      true,
    );
    expect(canReportAssetDamage({ ...own, assetStatus: "RETIRED" })).toBe(
      false,
    );
    expect(canReportAssetDamage({ ...own, assetStatus: "LOST" })).toBe(false);
  });

  it("accepts damage condition values", () => {
    expect(isEssDamageCondition("FAIR")).toBe(true);
    expect(isEssDamageCondition("POOR")).toBe(true);
    expect(isEssDamageCondition("NEW")).toBe(false);
    expect(isEssDamageCondition(null)).toBe(false);
  });
});
