import { describe, expect, it } from "vitest";

import { arrangePlaceChanges } from "./asset-place";

const at = (time: string) => new Date(`2027-01-05T${time}:00Z`);
const store = { id: "store", name: "Main store" };
const ict = { id: "ict", name: "ICT office" };
const row = (id: string, from: typeof store | null, to: typeof store | null, source: string, time: string) => ({ id, from, to, source, at: at(time), by: "Ann Lee" });

describe("where an asset has been", () => {
  it("lists plain moves and says where it started", () => {
    const h = arrangePlaceChanges([row("2", store, ict, "EDIT", "11:00"), row("1", null, store, "NEW", "10:00")], [], "ict");
    expect(h.moves.map((m) => [m.from, m.to, m.by])).toEqual([["Main store", "ICT office", "Ann Lee"]]);
    expect(h).toMatchObject({ startedAt: "Main store", earlierUnknown: false });
  });

  it("tells sending to an office and taking back once, on the assignment", () => {
    const sent = { id: "a1", locationId: "ict", assignedAt: at("00:00"), createdAt: at("11:00"), returnedAt: at("12:00") };
    const h = arrangePlaceChanges([row("3", ict, null, "CUSTODY", "12:00"), row("2", store, ict, "CUSTODY", "11:00")], [sent], null);
    expect(h.moves).toEqual([]);
    expect(h.cameFrom).toEqual({ a1: "Main store" });
    expect(h.wentOutAt.a1).toBe(at("11:00").toISOString());
    expect(h.earlierUnknown).toBe(true);
  });

  it("still lists a lost asset's place, even if it was once assigned there", () => {
    const old = { id: "a1", locationId: "ict", assignedAt: at("01:00"), createdAt: at("01:00"), returnedAt: at("02:00") };
    expect(arrangePlaceChanges([row("9", ict, null, "CHECK", "12:00")], [old], null).moves).toHaveLength(1);
  });

  it("does not show joining two records of one place as a move", () => {
    expect(arrangePlaceChanges([row("2", store, store, "EDIT", "11:00")], [], "store").moves).toEqual([]);
  });

  it("admits earlier places are unknown for an asset that already had one", () => {
    expect(arrangePlaceChanges([], [], "store").earlierUnknown).toBe(true);
    expect(arrangePlaceChanges([], [], null).earlierUnknown).toBe(false);
  });
});
