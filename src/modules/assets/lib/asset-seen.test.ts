import { describe, expect, it } from "vitest";

import { groupAssets, parseAssetGroupBy } from "./register-groups";
import { notSeenSince } from "./asset-seen";

describe("not seen for a while", () => {
  it("goes back six months, staying inside a shorter month", () => {
    expect(notSeenSince(new Date("2027-07-15T10:00:00Z")).toISOString()).toBe("2027-01-15T10:00:00.000Z");
    expect(notSeenSince(new Date("2027-08-31T10:00:00Z")).toISOString()).toBe("2027-02-28T10:00:00.000Z");
  });
});

describe("the register by place, person or department", () => {
  it("puts every asset in one group, unset last, so the groups add up", () => {
    const rows = [{ p: null }, { p: "Store" }, { p: "Annex" }, { p: "Store" }];
    const groups = groupAssets(rows, "place", (row) => (row.p ? { key: row.p, label: row.p } : null));
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([["Annex", 1], ["Store", 2], ["No place recorded", 1]]);
  });
  it("ignores a grouping it does not know", () => {
    expect(parseAssetGroupBy("colour")).toBeNull();
    expect(parseAssetGroupBy("person")).toBe("person");
  });
});
