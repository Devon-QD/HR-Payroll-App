import { describe, expect, it } from "vitest";

import { assetAttentionItems } from "./asset-overview";

const base = {
  recordGaps: [],
  warranty: null,
  loanOverdue: false,
  loanDue: null,
  openCustodyPrecision: null,
  verification: "VERIFIED" as const,
  missing: false,
  purchaseUnrecorded: false,
};

describe("asset attention items", () => {
  it("is empty for a healthy, verified asset", () => {
    expect(assetAttentionItems(base)).toEqual([]);
  });

  it("puts the urgent items first", () => {
    const items = assetAttentionItems({
      ...base,
      missing: true,
      loanOverdue: true,
      loanDue: "2026-11-30",
      verification: "DISCREPANCY",
      warranty: { kind: "expiring", daysUntilEnd: 12, endsOn: "2026-12-19" },
      recordGaps: [{ key: "assetTag", label: "Asset tag" }],
    });
    expect(items.map((item) => item.key)).toEqual(["missing", "loan", "verification", "warranty", "gap-assetTag"]);
    expect(items[1].label).toBe("Loan overdue since 2026-11-30");
    expect(items[3].label).toBe("Warranty ends in 12 days");
  });

  it("flags an unknown or approximate original issue date", () => {
    expect(assetAttentionItems({ ...base, openCustodyPrecision: "UNKNOWN" })[0].label).toBe("Original issue date unknown");
    expect(assetAttentionItems({ ...base, openCustodyPrecision: "YEAR" })[0].label).toBe("Original issue date is approximate");
    expect(assetAttentionItems({ ...base, openCustodyPrecision: "EXACT" })).toEqual([]);
  });

  it("reports verification states other than verified", () => {
    expect(assetAttentionItems({ ...base, verification: "VERIFICATION_OVERDUE" })[0].tone).toBe("warning");
    expect(assetAttentionItems({ ...base, verification: "AWAITING_VERIFICATION" })[0].tone).toBe("info");
    // Never verified is normal for a new register; not an attention item.
    expect(assetAttentionItems({ ...base, verification: "NOT_YET_VERIFIED" })).toEqual([]);
    expect(assetAttentionItems({ ...base, verification: null })).toEqual([]);
  });

  it("does not flag an expired warranty (it is history, not an action)", () => {
    expect(assetAttentionItems({ ...base, warranty: { kind: "expired", daysUntilEnd: -3, endsOn: "2026-12-04" } })).toEqual([]);
  });
});
