import { describe, expect, it } from "vitest";

import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";
import { registerStockScope, stockRegisterOf, unionWithin } from "@/src/modules/inventory/lib/stock-registers";

const nodes = [
  { id: "supplies", parentId: null, managementGroupId: null },
  { id: "toner", parentId: "supplies", managementGroupId: "ict" },
  { id: "ink", parentId: "toner", managementGroupId: null },
  { id: "drums", parentId: "toner", managementGroupId: "fac" },
];
const grant = (level: "VIEW" | "MANAGE", registers: string[], more: object = {}) => ({
  source: "user", actions: REGISTER_LEVEL_ACTIONS[level], categoryCodes: [], locationIds: [], managementGroupIds: registers, departmentIds: [], ...more,
});

describe("stock looked after by a register", () => {
  it("follows the parent until a kind has a register of its own", () => {
    expect(["supplies", "toner", "ink", "drums"].map((id) => stockRegisterOf(id, nodes))).toEqual([null, "ict", "ict", "fac"]);
  });

  it("managers do every job on their stock, but not new items or settings; viewers only see, without cost", () => {
    const manager = registerStockScope([grant("MANAGE", ["ict"])], nodes);
    expect([...manager.keys()].sort()).toEqual([
      "inventory.adjust", "inventory.cost.view", "inventory.issue", "inventory.receive", "inventory.stocktake",
      "inventory.stocktake.approve", "inventory.thresholds.manage", "inventory.transfer", "inventory.view",
    ]);
    for (const stock of manager.values()) expect(stock).toEqual(["toner", "ink"]);
    expect([...registerStockScope([grant("VIEW", ["ict"])], nodes)]).toEqual([["inventory.view", ["toner", "ink"]]]);
  });

  it("keeps two registers apart: managing one does not add to viewing another", () => {
    const both = registerStockScope([grant("MANAGE", ["ict"]), grant("VIEW", ["fac"])], nodes);
    expect(both.get("inventory.view")).toEqual(["toner", "ink", "drums"]);
    expect(both.get("inventory.issue")).toEqual(["toner", "ink"]);
  });

  it("gives nothing for role permissions, narrowed access or a register with no stock", () => {
    for (const none of [grant("MANAGE", [], { source: "permission" }), grant("MANAGE", ["ict"], { locationIds: ["room"] }), grant("MANAGE", ["fleet"])]) {
      expect(registerStockScope([none], nodes).size).toBe(0);
    }
  });

  it("joins limits, where no limit wins", () => {
    expect(unionWithin(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(unionWithin(["a"], null)).toBeNull();
  });
});
