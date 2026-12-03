import { describe, expect, it } from "vitest";

import { periodKeyOf, sinceLabel, trendHint } from "@/src/modules/assets/lib/asset-trend";

describe("asset tile trends", () => {
  it("says how a count moved since the snapshot", () => {
    expect(trendHint(8, 5, "1 Dec")).toBe("+3 since 1 Dec");
    expect(trendHint(4, 5, "1 Dec")).toBe("−1 since 1 Dec");
    expect(trendHint(5, 5, "1 Dec")).toBe("No change since 1 Dec");
    expect(trendHint(5, null, "1 Dec")).toBeNull();
  });

  it("keys months in UTC and labels days in Trinidad time", () => {
    expect(periodKeyOf(new Date("2026-12-03T10:00:00Z"))).toBe("2026-12");
    expect(sinceLabel(new Date("2026-12-01T12:00:00Z"))).toBe("1 Dec");
  });
});
