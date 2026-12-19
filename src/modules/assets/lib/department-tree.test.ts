import { describe, expect, it } from "vitest";

import { validateAssetGrantInput, type GrantValidationContext } from "@/src/modules/assets/authz/asset-grant-input";
import {
  assetScopeWhere,
  canActOnAsset,
  canMoveAsset,
  compileAssetScope,
  grantIsWithin,
  type AssetGrant,
  type AssetGroupIndex,
  type AssetScopeFacts,
} from "@/src/modules/assets/authz/asset-scope";
import {
  departmentDeleteBlocker,
  departmentParentBlocker,
  departmentPathLabel,
  departmentRoleIsCurrent,
  departmentSubtree,
  departmentTreeOrder,
  effectiveCustodianDepartment,
  type DepartmentNode,
} from "@/src/modules/assets/lib/department-tree";

const dept = (id: string, name: string, parentId: string | null, isActive = true): DepartmentNode => ({
  id,
  name,
  parentId,
  code: id.toUpperCase(),
  kind: null,
  isActive,
});

// Corporate Services › Finance › Accounts Payable;  Corporate Services › HR;  Operations › Fleet
const nodes: DepartmentNode[] = [
  dept("corp", "Corporate Services", null),
  dept("fin", "Finance", "corp"),
  dept("ap", "Accounts Payable", "fin"),
  dept("hr", "Human Resources", "corp"),
  dept("ops", "Operations", null),
  dept("fleet", "Fleet", "ops"),
  dept("old", "Old Projects Unit", "ops", false),
];

describe("department tree", () => {
  it("paths, subtrees and order", () => {
    expect(departmentPathLabel("ap", nodes)).toBe("Corporate Services › Finance › Accounts Payable");
    expect([...departmentSubtree("corp", nodes)].sort()).toEqual(["ap", "corp", "fin", "hr"]);
    expect(departmentTreeOrder(nodes).map((n) => `${n.depth}:${n.id}`)).toEqual([
      "0:corp",
      "1:fin",
      "2:ap",
      "1:hr",
      "0:ops",
      "1:fleet",
      "1:old",
    ]);
  });

  it("refuses loops and inactive parents; an unchanged move is fine", () => {
    expect(departmentParentBlocker("corp", "ap", nodes)).toContain("itself");
    expect(departmentParentBlocker("fin", "fin", nodes)).toContain("itself");
    expect(departmentParentBlocker("hr", "old", nodes)).toContain("active");
    expect(departmentParentBlocker("hr", "gone", nodes)).toContain("couldn't find");
    expect(departmentParentBlocker("hr", "ops", nodes)).toBeNull();
    expect(departmentParentBlocker(null, "fin", nodes)).toBeNull();
    expect(departmentParentBlocker("hr", null, nodes)).toBeNull();
  });
});

describe("custodians", () => {
  const at = new Date("2026-12-06T12:00:00Z");
  it("a role is current from its start until it ends", () => {
    const row = { role: "CUSTODIAN", effectiveFrom: "2026-01-01", effectiveUntil: null, endedAt: null };
    expect(departmentRoleIsCurrent(row, at)).toBe(true);
    expect(departmentRoleIsCurrent({ ...row, endedAt: "2026-06-01" }, at)).toBe(false);
    expect(departmentRoleIsCurrent({ ...row, effectiveUntil: "2026-12-01" }, at)).toBe(false);
    expect(departmentRoleIsCurrent({ ...row, effectiveFrom: "2027-01-01" }, at)).toBe(false);
  });

  it("a unit without its own custodian falls back to the nearest one above", () => {
    const holders = new Set(["corp", "fin"]);
    expect(effectiveCustodianDepartment("ap", nodes, (id) => holders.has(id))).toBe("fin");
    expect(effectiveCustodianDepartment("hr", nodes, (id) => holders.has(id))).toBe("corp");
    expect(effectiveCustodianDepartment("fleet", nodes, (id) => holders.has(id))).toBeNull();
  });
});

describe("deleting a department in HR", () => {
  it("is blocked while the tree or the asset register still uses it", () => {
    const none = { children: 0, assetRoles: 0, assets: 0, grants: 0 };
    expect(departmentDeleteBlocker(none)).toBeNull();
    expect(departmentDeleteBlocker({ ...none, children: 1 })).toContain("sub-departments");
    expect(departmentDeleteBlocker({ ...none, assets: 2 })).toContain("Transfer");
    expect(departmentDeleteBlocker({ ...none, assetRoles: 1 })).toContain("Deactivate");
    expect(departmentDeleteBlocker({ ...none, grants: 1 })).toContain("grants");
  });
});

describe("department scope on asset grants", () => {
  const index: AssetGroupIndex = {
    definitionGroups: new Map(),
    legacyCategoryGroups: new Map(),
    locationParents: new Map(),
    departmentParents: new Map(nodes.map((n) => [n.id, n.parentId])),
  };
  const grant = (partial: Partial<AssetGrant> & Pick<AssetGrant, "actions">): AssetGrant => ({
    id: "g",
    source: "user",
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: [],
    departmentIds: [],
    ...partial,
  });
  const asset = (responsibleDepartmentId: string | null, category = "FURNITURE"): AssetScopeFacts => ({
    category,
    locationId: null,
    categoryDefinitionId: null,
    responsibleDepartmentId,
  });
  const corporate = [grant({ actions: ["view", "edit"], departmentIds: ["corp"] })];

  it("a division grant covers its departments and units, not another division", () => {
    expect(canActOnAsset(corporate, "view", asset("ap"), index)).toBe(true);
    expect(canActOnAsset(corporate, "view", asset("corp"), index)).toBe(true);
    expect(canActOnAsset(corporate, "view", asset("fleet"), index)).toBe(false);
    // No department recorded: a department-scoped grant does not reach it.
    expect(canActOnAsset(corporate, "view", asset(null), index)).toBe(false);
  });

  it("the compiled filter lists the whole subtree", () => {
    const where = assetScopeWhere(compileAssetScope(corporate, "view", index)) as {
      responsibleDepartmentId: { in: string[] };
    };
    expect([...where.responsibleDepartmentId.in].sort()).toEqual(["ap", "corp", "fin", "hr"]);
  });

  it("AND with the other dimensions: furniture in Finance only", () => {
    const financeFurniture = [grant({ actions: ["view"], departmentIds: ["fin"], categoryCodes: ["FURNITURE"] })];
    expect(canActOnAsset(financeFurniture, "view", asset("ap"), index)).toBe(true);
    expect(canActOnAsset(financeFurniture, "view", asset("ap", "COMPUTER_EQUIPMENT"), index)).toBe(false);
    expect(canActOnAsset(financeFurniture, "view", asset("hr"), index)).toBe(false);
  });

  it("moving an asset to another department needs edit on both sides", () => {
    expect(canMoveAsset(corporate, "edit", asset("fin"), asset("hr"), index)).toBe(true);
    expect(canMoveAsset(corporate, "edit", asset("fin"), asset("fleet"), index)).toBe(false);
    expect(canMoveAsset(corporate, "edit", asset("fleet"), asset("fin"), index)).toBe(false);
  });

  it("a delegation may name a unit inside the parent's division, not another division", () => {
    const parent = grant({ actions: ["view"], departmentIds: ["corp"] });
    expect(grantIsWithin(grant({ actions: ["view"], departmentIds: ["ap"] }), parent, index)).toBe(true);
    expect(grantIsWithin(grant({ actions: ["view"], departmentIds: ["fleet"] }), parent, index)).toBe(false);
    expect(grantIsWithin(grant({ actions: ["view"] , categoryCodes: ["FURNITURE"] }), parent, index)).toBe(false);
  });

  it("grant input: departments must exist and count as a limit", () => {
    const context: GrantValidationContext = {
      knownLocationIds: new Set(),
      knownGroupIds: new Set(),
      knownDepartmentIds: new Set(["fin"]),
      subjectExists: true,
      actorIsAdministrator: true,
      parent: null,
      actorUserId: "admin",
    };
    const input = {
      subjectKind: "user" as const,
      subjectId: "u1",
      actions: ["view"],
      organisationWide: false,
      categoryCodes: [],
      locationIds: [],
      managementGroupIds: [],
      departmentIds: ["fin"],
      effectiveFrom: new Date("2026-12-01"),
      effectiveUntil: null,
      reason: null,
      delegatedFromGrantId: null,
    };
    expect(validateAssetGrantInput(input, context).ok).toBe(true);
    const gone = validateAssetGrantInput({ ...input, departmentIds: ["gone"] }, context);
    expect(gone.ok ? "" : gone.message).toContain("departments");
    const wide = validateAssetGrantInput({ ...input, organisationWide: true }, context);
    expect(wide.ok ? "" : wide.message).toContain("cannot also be limited");
  });
});
