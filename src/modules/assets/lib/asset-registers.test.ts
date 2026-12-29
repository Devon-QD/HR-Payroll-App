import { describe, expect, it } from "vitest";

import { isAssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  alreadyCovered,
  registerIsEmpty,
  parseRegisterEntries,
  planRegisterAccess,
  REGISTER_LEVEL_ACTIONS,
  type RegisterGrantFacts,
  registerLead,
  registerLevelOf,
  simpleRegisterGrant,
  suggestedAssetType,
} from "@/src/modules/assets/lib/asset-registers";
import { STARTER_CATEGORIES, STARTER_GROUPS } from "@/src/modules/assets/lib/asset-groups";

describe("the three levels", () => {
  it("View only sees no cost and changes nothing", () => {
    expect(REGISTER_LEVEL_ACTIONS.VIEW).toEqual(["view", "export"]);
    expect(REGISTER_LEVEL_ACTIONS.VIEW).not.toContain("view_cost");
  });

  it("Manage includes adding, repairs and retiring, but never access or setup", () => {
    for (const action of ["register", "edit", "assign", "approve_disposal", "view_cost"]) expect(REGISTER_LEVEL_ACTIONS.MANAGE).toContain(action);
    for (const action of ["manage_permissions", "configure_categories"]) expect(REGISTER_LEVEL_ACTIONS.MANAGE).not.toContain(action);
    expect(REGISTER_LEVEL_ACTIONS.MANAGE.every(isAssetAction)).toBe(true);
  });

  it("lets repairs only see and repair, and nothing about cost or custody", () => {
    expect(REGISTER_LEVEL_ACTIONS.REPAIR).toEqual(["view", "export", "maintain"]);
    expect(registerLevelOf(["maintain", "view", "export"])).toBe("REPAIR");
    expect(alreadyCovered("VIEW", "REPAIR")).toBe(false);
    expect(alreadyCovered("MANAGE", "REPAIR")).toBe(true);
  });

  it("recognises a level only when the actions match exactly", () => {
    expect(registerLevelOf(["export", "view"])).toBe("VIEW");
    expect(registerLevelOf([...REGISTER_LEVEL_ACTIONS.MANAGE].reverse())).toBe("MANAGE");
    expect(registerLevelOf(["view"])).toBeNull();
    expect(registerLevelOf(["view", "edit"])).toBeNull();
  });
});

describe("which access the register panel owns", () => {
  const grant: RegisterGrantFacts = {
    actions: ["view", "export"],
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: ["g1"],
    departmentIds: [],
    effectiveUntil: null,
    delegatedFromGrantId: null,
    subjectKind: "department",
  };

  it("a whole register for a department or person", () => {
    expect(simpleRegisterGrant(grant)).toEqual({ groupId: "g1", level: "VIEW" });
    expect(simpleRegisterGrant({ ...grant, subjectKind: "user" })).toEqual({ groupId: "g1", level: "VIEW" });
  });

  it("never one it would lose something of", () => {
    const odd: Partial<RegisterGrantFacts>[] = [
      { subjectKind: "role" },
      { subjectKind: "group" },
      { organisationWide: true },
      { managementGroupIds: ["g1", "g2"] },
      { locationIds: ["l1"] },
      { categoryCodes: ["PERIPHERAL"] },
      { departmentIds: ["d1"] },
      { effectiveUntil: "2027-01-01" },
      { delegatedFromGrantId: "x" },
      { actions: ["view"] },
    ];
    for (const change of odd) expect(simpleRegisterGrant({ ...grant, ...change })).toBeNull();
  });
});

describe("saving the panel", () => {
  const facilities = { grantId: "a", kind: "department" as const, id: "d1", level: "MANAGE" as const };
  const nadia = { grantId: "b", kind: "user" as const, id: "u1", level: "VIEW" as const };

  it("leaves unchanged rows alone", () => {
    expect(planRegisterAccess([facilities, nadia], [facilities, nadia].map(({ kind, id, level }) => ({ kind, id, level })))).toEqual({ revoke: [], give: [] });
  });

  it("ends and gives again when a level changes, ends what was removed, gives what was added", () => {
    const plan = planRegisterAccess(
      [facilities, nadia],
      [
        { kind: "department", id: "d1", level: "VIEW" },
        { kind: "user", id: "u2", level: "MANAGE" },
      ],
    );
    expect(plan.revoke).toEqual(["a", "b"]);
    expect(plan.give).toEqual([
      { kind: "department", id: "d1", level: "VIEW" },
      { kind: "user", id: "u2", level: "MANAGE" },
    ]);
  });

  it("ends a repeat of the same access", () => {
    expect(planRegisterAccess([facilities, { ...facilities, grantId: "c" }], [facilities])).toEqual({ revoke: ["c"], give: [] });
  });

  it("refuses anything unexpected", () => {
    expect(parseRegisterEntries('[{"kind":"user","id":"u1","level":"VIEW"}]')).toEqual([{ kind: "user", id: "u1", level: "VIEW" }]);
    for (const bad of ["nope", "{}", "[null]", '[{"kind":"role","id":"r","level":"VIEW"}]', '[{"kind":"user","id":"u","level":"ALL"}]', '[{"kind":"user","id":"u","level":"VIEW"},{"kind":"user","id":"u","level":"MANAGE"}]']) {
      expect(parseRegisterEntries(bad)).toBeNull();
    }
  });
});

describe("warnings when giving a register", () => {
  it("says when nothing belongs to it", () => {
    expect(registerIsEmpty({ categories: 0, stockKinds: 0 })).toBe(true);
    expect(registerIsEmpty({ categories: 1, stockKinds: 0 })).toBe(false);
    expect(registerIsEmpty({ categories: 0, stockKinds: 1 })).toBe(false);
  });

  it("says when the person's role already gives all of it, and not when it gives less", () => {
    expect(alreadyCovered("MANAGE", "VIEW")).toBe(true);
    expect(alreadyCovered("MANAGE", "MANAGE")).toBe(true);
    expect(alreadyCovered("VIEW", "VIEW")).toBe(true);
    expect(alreadyCovered("VIEW", "MANAGE")).toBe(false);
    expect(alreadyCovered(undefined, "VIEW")).toBe(false);
  });
});

describe("what each register shows", () => {
  it("has its own column", () => {
    expect(registerLead("ICT")).toBe("warranty");
    expect(registerLead("FURNITURE")).toBe("condition");
    expect(registerLead("FLEET")).toBe("nextService");
    expect(registerLead("TOOLS")).toBe("warranty");
  });

  it("a chair is not a laptop", () => {
    expect(suggestedAssetType("OFFICE_CHAIRS")).toBe("OTHER");
    expect(suggestedAssetType("LAPTOPS")).toBe("LAPTOP");
  });

  it("every suggested kind of asset belongs to a register", () => {
    const groups = new Set(STARTER_GROUPS.map((group) => group.code));
    const group = (code: string) => STARTER_CATEGORIES.find((category) => category.code === code)?.groupCode;
    for (const code of ["PRINTERS", "COPIERS"]) expect(group(code)).toBe("ICT");
    for (const code of ["KITCHEN_APPLIANCES", "AIR_CONDITIONERS", "DESKS"]) expect(group(code)).toBe("FURNITURE");
    for (const category of STARTER_CATEGORIES) if (category.parentCode) expect(groups.has(category.groupCode ?? "")).toBe(true);
  });
});
