import { describe, expect, it } from "vitest";

import { planChanges, type ChangeAsset } from "./change-many";

const asset = (id: string, over: Partial<ChangeAsset> = {}): ChangeAsset => ({ id, label: id, updatedAt: "", locationId: "store", place: "Store", departmentId: null, department: null, condition: "GOOD", heldBy: null, ...over });
const names = { places: [{ id: "store", label: "Store" }, { id: "hall", label: "Hall" }], departments: [{ id: "ict", label: "ICT" }] };
const none = { locationId: "", departmentId: "", condition: "" };

describe("changing many assets", () => {
  it("changes only what was chosen and is different", () => {
    const [a, b] = planChanges([asset("a"), asset("b", { locationId: "hall", place: "Hall" })], { ...none, locationId: "hall" }, names);
    expect(a!.data).toEqual({ locationId: "hall" });
    expect(a!.changes).toEqual([{ what: "Place", from: "Store", to: "Hall" }]);
    expect(b!.changes).toEqual([]);
    expect(planChanges([asset("a")], none, names)[0]!.data).toEqual({});
  });
  it("leaves the place of what someone holds, but changes the rest", () => {
    const [held] = planChanges([asset("a", { heldBy: "Ann Lee" })], { locationId: "hall", departmentId: "ict", condition: "FAIR" }, names);
    expect(held!.keepsPlace).toBe("Ann Lee");
    expect(held!.data).toEqual({ responsibleDepartmentId: "ict", condition: "FAIR" });
  });
  it("ignores a place or department that is not on offer", () => {
    expect(planChanges([asset("a")], { ...none, locationId: "x", departmentId: "y" }, names)[0]!.changes).toEqual([]);
  });
});
