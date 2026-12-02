import { describe, expect, it } from "vitest";

import { bulkSummary, cleanIds, stillArchived } from "@/src/modules/communication/archive/archive-rules";

describe("archive", () => {
  it("stays archived until something new happens", () => {
    expect(stillArchived("2026-12-02T10:00:00Z", "2026-12-02T09:00:00Z")).toBe(true);
    expect(stillArchived("2026-12-02T10:00:00Z", "2026-12-02T10:00:00Z")).toBe(true);
    expect(stillArchived("2026-12-02T10:00:00Z", "2026-12-02T10:00:01Z")).toBe(false);
    expect(stillArchived(null, "2026-12-02T10:00:00Z")).toBe(false);
    expect(stillArchived(new Date("2026-12-02T10:00:00Z"), new Date("2026-12-01T10:00:00Z"))).toBe(true);
  });

  it("cleans a bulk selection", () => {
    expect(cleanIds(["a", "a", "", 3, "b"])).toEqual(["a", "b"]);
    expect(cleanIds("a")).toEqual([]);
    expect(cleanIds(Array.from({ length: 300 }, (_, i) => `id${i}`))).toHaveLength(200);
    expect(cleanIds(["x".repeat(65)])).toEqual([]);
  });

  it("summarises what happened", () => {
    expect(bulkSummary("archived", 2)).toBe("2 archived");
    expect(bulkSummary("archived", 0, { count: 1, reason: "could not be archived" })).toBe("Nothing archived · 1 could not be archived");
  });
});
