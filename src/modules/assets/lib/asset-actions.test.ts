import { describe, expect, it } from "vitest";

import { assetActions, type AssetActionFacts } from "./asset-actions";

const all = { give: true, move: true, repair: true };
const labels = (facts: Partial<AssetActionFacts>) => assetActions({ status: "AVAILABLE", held: false, paired: false, atRepairer: false, can: all, ...facts }).map((a) => a.label);

describe("what can be done with an asset", () => {
  it("puts the likely next step first", () => {
    expect(labels({})).toEqual(["Give out", "Move", "Send for repair"]);
    expect(labels({ status: "ASSIGNED", held: true })).toEqual(["Take back", "Give to someone else", "Move", "Send for repair"]);
    expect(labels({ status: "IN_REPAIR", atRepairer: true })).toEqual(["Back from repair"]);
    expect(labels({ status: "IN_REPAIR", held: true, atRepairer: true })).toEqual(["Back from repair", "Take back"]);
  });
  it("leaves a paired item with its parent, except to repair it", () => {
    expect(labels({ paired: true })).toEqual(["Send for repair"]);
  });
  it("adds service and odometer to a vehicle, for whoever looks after it", () => {
    expect(labels({ driven: true })).toEqual(["Give out", "Move", "Send for repair", "Record service", "Odometer"]);
    expect(labels({ driven: true, status: "IN_REPAIR", atRepairer: true })).toEqual(["Back from repair"]);
    expect(labels({ driven: true, can: { give: true, move: true, repair: false } })).toEqual(["Give out", "Move"]);
  });
  it("offers only what the person may do, and nothing once it has ended", () => {
    expect(labels({ can: { give: false, move: false, repair: false } })).toEqual([]);
    expect(labels({ can: { give: true, move: false, repair: false } })).toEqual(["Give out"]);
    expect(labels({ status: "RETIRED" })).toEqual([]);
  });
});
