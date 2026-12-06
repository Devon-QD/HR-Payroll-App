import { describe, expect, it } from "vitest";

import {
  validateAssetGrantInput,
  type AssetGrantInput,
  type GrantValidationContext,
} from "@/src/modules/assets/authz/asset-grant-input";

const from = new Date("2027-01-01T00:00:00Z");
const later = new Date("2027-03-01T00:00:00Z");

function input(partial: Partial<AssetGrantInput> = {}): AssetGrantInput {
  return {
    subjectKind: "user",
    subjectId: "user-furniture",
    actions: ["view", "edit"],
    organisationWide: false,
    categoryCodes: ["FURNITURE"],
    locationIds: [],
    managementGroupIds: [],
    departmentIds: [],
    effectiveFrom: from,
    effectiveUntil: null,
    reason: null,
    delegatedFromGrantId: null,
    ...partial,
  };
}

const admin: GrantValidationContext = {
  knownLocationIds: new Set(["loc-gm"]),
  knownGroupIds: new Set(["grp-ict", "grp-furniture"]),
  knownDepartmentIds: new Set(),
  subjectExists: true,
  actorIsAdministrator: true,
  parent: null,
  actorUserId: "user-admin",
};

describe("validateAssetGrantInput", () => {
  it("accepts a well-formed scoped grant from an administrator", () => {
    const result = validateAssetGrantInput(input(), admin);
    expect(result.ok).toBe(true);
  });

  it("de-duplicates and trims lists", () => {
    const result = validateAssetGrantInput(
      input({ actions: ["view", " view "], categoryCodes: ["FURNITURE", "FURNITURE"] }),
      admin,
    );
    expect(result.ok && result.grant.actions).toEqual(["view"]);
    expect(result.ok && result.grant.categoryCodes).toEqual(["FURNITURE"]);
  });

  it.each([
    ["no actions", input({ actions: [] }), "at least one action"],
    ["unknown action", input({ actions: ["delete_everything"] }), "Unknown action"],
    ["unknown category", input({ categoryCodes: ["HVAC"] }), "Unknown category"],
    ["unknown location", input({ locationIds: ["loc-gone"] }), "no longer exists"],
    ["no scope, not org-wide", input({ categoryCodes: [] }), "at least one group, category, department or location"],
    ["org-wide with limits", input({ organisationWide: true }), "cannot also be limited"],
    ["end before start", input({ effectiveUntil: from }), "after the start"],
  ])("rejects %s", (_label, value, message) => {
    const result = validateAssetGrantInput(value, admin);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain(message);
  });

  it("rejects an unknown subject", () => {
    const result = validateAssetGrantInput(input(), { ...admin, subjectExists: false });
    expect(result.ok).toBe(false);
  });

  it("only administrators give new (non-delegated) access", () => {
    const result = validateAssetGrantInput(input(), { ...admin, actorIsAdministrator: false });
    expect(!result.ok && result.message).toContain("administrator");
  });

  describe("delegation", () => {
    const parent = {
      id: "parent",
      source: "user" as const,
      actions: ["view", "edit", "assign"] as const,
      organisationWide: false,
      categoryCodes: ["FURNITURE"],
      locationIds: [],
      managementGroupIds: [],
      departmentIds: [],
      effectiveUntil: new Date("2027-06-30T00:00:00Z"),
      userId: "user-furniture",
    };
    const officer: GrantValidationContext = {
      ...admin,
      actorIsAdministrator: false,
      actorUserId: "user-furniture",
      parent: { ...parent, actions: [...parent.actions] },
    };
    const delegated = (partial: Partial<AssetGrantInput> = {}) =>
      input({
        subjectId: "user-deputy",
        actions: ["view", "assign"],
        delegatedFromGrantId: "parent",
        effectiveUntil: later,
        ...partial,
      });

    it("a narrower, time-limited delegation of your own grant is allowed", () => {
      expect(validateAssetGrantInput(delegated(), officer).ok).toBe(true);
    });

    it.each([
      ["someone else's grant", { ...officer, parent: { ...officer.parent!, userId: "someone-else" } }, delegated(), "your own"],
      ["a missing parent", { ...officer, parent: null }, delegated(), "your own"],
      ["to yourself", officer, delegated({ subjectId: "user-furniture" }), "someone else"],
      ["wider actions", officer, delegated({ actions: ["approve_disposal"] }), "wider"],
      ["wider scope", officer, delegated({ categoryCodes: ["COMPUTER_EQUIPMENT"] }), "wider"],
      ["no end date", officer, delegated({ effectiveUntil: null }), "end date"],
      ["outlasting the parent", officer, delegated({ effectiveUntil: new Date("2027-12-31T00:00:00Z") }), "outlast"],
      [
        "permission management",
        { ...officer, parent: { ...officer.parent!, actions: ["manage_permissions" as const] } },
        delegated({ actions: ["manage_permissions"] }),
        "cannot be delegated",
      ],
    ])("rejects delegating %s", (_label, context, value, message) => {
      const result = validateAssetGrantInput(value, context);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.message).toContain(message);
    });
  });
});
