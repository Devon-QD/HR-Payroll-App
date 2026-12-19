import { describe, expect, it } from "vitest";

import { assetAttentionReason, mergeAttention, type AttentionRow } from "@/src/modules/assets/lib/resource-overview";

const now = new Date("2026-12-19T10:00:00Z");

describe("assetAttentionReason", () => {
  it("puts an overdue loan first, with the days overdue", () => {
    expect(assetAttentionReason({ warrantyEndsOn: new Date("2026-01-01"), overdueSince: new Date("2026-12-14") }, now)).toEqual({ detail: "Loan 5 days overdue", badge: "Overdue return", tone: "danger" });
  });
  it("says when a warranty has ended or is ending", () => {
    expect(assetAttentionReason({ warrantyEndsOn: new Date("2026-12-01"), overdueSince: null }, now).detail).toBe("Warranty expired");
    expect(assetAttentionReason({ warrantyEndsOn: new Date("2026-12-19"), overdueSince: null }, now).detail).toBe("Warranty ends today");
    expect(assetAttentionReason({ warrantyEndsOn: new Date("2027-01-18"), overdueSince: null }, now)).toEqual({ detail: "Warranty ends in 30 days", badge: "Warranty", tone: "info" });
  });
});

describe("mergeAttention", () => {
  const row = (key: string, tone: AttentionRow["tone"]): AttentionRow => ({ key, tone, kind: "stock", title: key, detail: "", badge: "", href: "/" });
  it("lists the most urgent first across both engines, keeping each list's order", () => {
    const merged = mergeAttention([row("low", "warning"), row("out", "danger")], [row("warranty", "info"), row("loan", "danger")]);
    expect(merged.map((r) => r.key)).toEqual(["out", "loan", "low", "warranty"]);
  });
});
