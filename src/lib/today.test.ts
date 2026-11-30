import { describe, expect, it } from "vitest";

import { isoDateInTimeZone } from "@/src/lib/today";

describe("isoDateInTimeZone", () => {
  it("uses the business date, not the UTC date, in the evening", () => {
    // 21:30 in Port of Spain (UTC-4) is 01:30 UTC the next day.
    const evening = new Date("2026-12-01T01:30:00Z");
    expect(evening.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(isoDateInTimeZone(evening, "America/Port_of_Spain")).toBe(
      "2026-11-30",
    );
  });

  it("falls back to UTC for an unknown zone", () => {
    expect(isoDateInTimeZone(new Date("2026-01-02T03:00:00Z"), "Not/AZone")).toBe(
      "2026-01-02",
    );
  });
});
