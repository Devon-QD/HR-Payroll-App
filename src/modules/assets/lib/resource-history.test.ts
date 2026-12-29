import { describe, expect, it } from "vitest";

import { backAt, groupsIn, newestFirst, outAt, type HistoryEvent } from "./resource-history";

const event = (id: string, on: string, sort: number, group: HistoryEvent["group"] = "hands"): HistoryEvent => ({ id, on, sort, group, title: id, detail: null, by: null, asset: null, href: null });

describe("one history", () => {
  it("lists the newest first, and a return after the hand-over of the same day", () => {
    const midnight = new Date("2026-12-10T00:00:00.000Z");
    const recorded = new Date("2026-12-10T14:00:00.000Z");
    const out = outAt(midnight, recorded);
    expect(out).toBe(recorded.getTime());
    expect(backAt(midnight, out)).toBeGreaterThan(out);
    const list = newestFirst([event("out", "2026-12-10", out), event("old", "2026-12-01", 5), event("back", "2026-12-10", backAt(midnight, out))]);
    expect(list.map((e) => e.id)).toEqual(["back", "out", "old"]);
  });
  it("goes by the day it happened when it was recorded later", () => {
    const happened = new Date("2026-11-01T00:00:00.000Z");
    expect(outAt(happened, new Date("2026-12-10T14:00:00.000Z"))).toBe(happened.getTime());
  });
  it("offers only the groups that have something", () => {
    expect(groupsIn([event("a", "2026-12-01", 1, "supplies"), event("b", "2026-12-01", 1)])).toEqual(["hands", "supplies"]);
  });
});
