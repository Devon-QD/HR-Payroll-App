import { describe, expect, it } from "vitest";

import { kindsOfRegister, parseRegisterKinds, planKinds, registerSuggestions, type RegisterKind } from "./register-kinds";

const kind = (id: string, parentId: string | null, registerId: string | null, count = 0, style?: RegisterKind["style"]): RegisterKind => ({ id, parentId, name: id, registerId, count, ...(style ? { style } : {}) });

describe("kindsOfRegister", () => {
  it("lists a kind once, with what is under it counted", () => {
    const kinds = [kind("computers", null, "ict", 1), kind("laptops", "computers", "ict", 5), kind("office", null, null), kind("printers", "office", "ict", 2), kind("shredders", "office", "furn")];
    expect(kindsOfRegister("ict", kinds).map(({ id, inside, total }) => ({ id, inside, total }))).toEqual([
      { id: "computers", inside: 1, total: 6 },
      { id: "printers", inside: 0, total: 2 },
    ]);
  });
  it("says when supplies under it are given out another way", () => {
    expect(kindsOfRegister("s", [kind("paper", null, "s", 0, "SELF_SERVE"), kind("labels", "paper", "s", 0, "RECORDED")])[0].mixed).toBe(true);
  });
});

describe("planKinds", () => {
  const nodes = [
    { id: "computers", parentId: null, managementGroupId: "ict", registerId: "ict" },
    { id: "laptops", parentId: "computers", managementGroupId: "ict", registerId: "ict" },
    { id: "phones", parentId: "computers", managementGroupId: "fac", registerId: "fac" },
    { id: "docks", parentId: "computers", managementGroupId: null, registerId: "ict" },
  ];
  it("adds only the kind chosen", () => {
    expect(planKinds("furn", nodes, ["computers"], [])).toEqual([{ id: "computers", to: "furn" }]);
  });
  it("takes a kind off with those under it, and leaves other registers alone", () => {
    expect(planKinds("ict", nodes, [], ["computers"])).toEqual([{ id: "computers", to: null }, { id: "laptops", to: null }]);
  });
  it("keeps one that was under it when that one is chosen", () => {
    expect(planKinds("ict", nodes, ["laptops"], ["computers"])).toEqual([{ id: "computers", to: null }]);
    expect(planKinds("ict", nodes, ["docks"], ["computers"])).toEqual([{ id: "computers", to: null }, { id: "laptops", to: null }, { id: "docks", to: "ict" }]);
  });
});

describe("registerSuggestions", () => {
  const registers = [{ id: "i", code: "ICT", name: "ICT" }, { id: "s", code: "STATIONARY", name: "Stationary" }, { id: "f", code: "FURNITURE", name: "Furniture" }];
  const equipment = [
    { id: "1", code: "COPIERS", name: "Copiers", registerId: null },
    { id: "2", code: "TVS_DISPLAYS", name: "TVs", registerId: null },
    { id: "3", code: "SHREDDERS", name: "Shredders", registerId: "i" },
    { id: "4", code: "OWN_KIND", name: "Own", registerId: null },
    { id: "5", code: "VEHICLES", name: "Vehicles", registerId: null },
  ];
  it("fills gaps only, and only for registers in use", () => {
    const out = registerSuggestions({ registers, equipment, supplies: [{ id: "p", name: "paper", parentId: null, registerId: null, isActive: true }] });
    expect(out.map(({ key, names, ids, missing }) => ({ key, names, ids, missing }))).toEqual([
      { key: "supplies:s", names: ["Paper", "Stationery"], ids: ["p"], missing: ["Stationery"] },
      { key: "equipment:i", names: ["Copiers"], ids: ["1"], missing: [] },
      { key: "equipment:f", names: ["TVs"], ids: ["2"], missing: [] },
    ]);
  });
  it("says nothing about supplies already placed, retired or not theirs to set up", () => {
    const placed = [{ id: "p", name: "Paper", parentId: null, registerId: "i", isActive: true }, { id: "q", name: "Stationery", parentId: null, registerId: null, isActive: false }];
    expect(registerSuggestions({ registers, equipment: [], supplies: placed })).toEqual([]);
    expect(registerSuggestions({ registers, equipment: [], supplies: null })).toEqual([]);
  });
});

describe("parseRegisterKinds", () => {
  const good = { registerId: "r", equipment: { add: ["a"], remove: [] }, supplies: { add: [], remove: [], styles: [{ id: "p", style: "SELF_SERVE" }] }, seen: { a: null }, every: { equipment: 12 } };
  it("reads what the panel sends and refuses anything else", () => {
    expect(parseRegisterKinds(JSON.stringify(good))).toEqual(good);
    expect(parseRegisterKinds("nope")).toBeNull();
    expect(parseRegisterKinds("null")).toBeNull();
    expect(parseRegisterKinds(JSON.stringify({ ...good, every: { equipment: 5 } }))).toBeNull();
    expect(parseRegisterKinds(JSON.stringify({ ...good, every: { other: 1 } }))).toBeNull();
    expect(parseRegisterKinds(JSON.stringify({ ...good, equipment: { add: [1], remove: [] } }))).toBeNull();
    expect(parseRegisterKinds(JSON.stringify({ ...good, supplies: { ...good.supplies, styles: [{ id: "p", style: "FREE" }] } }))).toBeNull();
  });
});
