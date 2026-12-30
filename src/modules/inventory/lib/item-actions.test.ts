import { describe, expect, it } from "vitest";

import { itemActions, recipientFields, type ItemActionFacts } from "./item-actions";

const all = { issue: true, receive: true, transfer: true, stocktake: true, adjust: true };
const facts = (over: Partial<ItemActionFacts> = {}): ItemActionFacts => ({ active: true, tracksBatches: false, selfServe: false, available: 5, places: 2, can: all, ...over });
const keys = (over: Partial<ItemActionFacts> = {}) => itemActions(facts(over)).map((action) => action.key);

describe("what can be done with a supply", () => {
  it("offers all four, giving out first", () => {
    expect(keys()).toEqual(["issue", "receive", "count", "transfer"]);
  });
  it("leaves out what cannot work", () => {
    expect(keys({ available: 0 })).toEqual(["receive", "count"]);
    expect(keys({ places: 1 })).toEqual(["issue", "receive", "count"]);
    expect(keys({ tracksBatches: true })).not.toContain("count");
    expect(keys({ active: false })).toEqual([]);
    expect(keys({ places: 0 })).toEqual([]);
  });
  it("lets someone who only counts count what staff take, and nothing else", () => {
    const can = { issue: false, receive: false, transfer: false, stocktake: true, adjust: false };
    expect(keys({ can, selfServe: true })).toEqual(["count"]);
    expect(keys({ can })).toEqual([]);
  });
});

describe("who it is for", () => {
  it("records the department with the person or machine", () => {
    expect(recipientFields("EMPLOYEE:e1", "d1")).toEqual({ recipientType: "EMPLOYEE", recipientId: "e1", departmentId: "d1" });
    expect(recipientFields("ASSET:a1", null)).toEqual({ recipientType: "ASSET", recipientId: "a1" });
    expect(recipientFields("DEPARTMENT:d2", null)).toEqual({ recipientType: "DEPARTMENT", departmentId: "d2" });
  });
  it("refuses anything else", () => {
    for (const bad of ["", "EMPLOYEE:", "OTHER:x", ":x"]) expect(recipientFields(bad, null)).toBeNull();
  });
});
