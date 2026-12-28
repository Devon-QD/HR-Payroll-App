import { beforeAll, describe, expect, it } from "vitest";

import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("moving assets to another register (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let move: typeof import("./move-register");
  let authz: typeof import("../authz/get-asset-access");
  let scope: typeof import("../authz/asset-scope");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    move = await import("./move-register");
    authz = await import("../authz/get-asset-access");
    scope = await import("../authz/asset-scope");
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Move ${stamp}`, code: `M${stamp}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `m-${stamp}@example.test`, firstName: "Mo", lastName: "Ver" } as never });
    const register = (name: string) => prisma.assetManagementGroup.create({ data: { organizationId, code: `${name}${stamp}`, name } });
    const [ict, facilities] = [await register("ICT"), await register("FAC")];
    const category = (name: string, more: object = {}) =>
      prisma.assetCategoryDefinition.create({ data: { organizationId, code: `${name}${stamp}`, name, ...more } as never });
    const office = await category("OFFICE", { legacyCategory: "OFFICE_EQUIPMENT" });
    const printers = await category("PRINTERS", { parentId: office.id });
    const laptops = await category("LAPTOPS", { managementGroupId: ict.id, legacyCategory: "COMPUTER_EQUIPMENT" });
    const asset = await prisma.asset.create({
      data: { organizationId, assetNumber: `A${stamp}`, assetType: "PRINTER", category: "OFFICE_EQUIPMENT", categoryDefinitionId: printers.id, attributes: { colour: "Black" }, notes: "Keep me" } as never,
    });
    const by = { userId: user.id, organizationId, audit: {} };
    return { organizationId, user, ict, facilities, office, printers, laptops, asset, by };
  }

  it("moves a whole kind: its assets follow, and the parent stays where it was", async () => {
    const t = await ready();
    const nodes = await prisma.assetCategoryDefinition.findMany({ where: { organizationId: t.organizationId } });
    await move.moveKindsToRegister(t.by, { categoryIds: [t.printers.id], register: t.ict, nodes });
    const index = await authz.loadAssetGroupIndex(t.organizationId);
    expect(scope.effectiveGroupId(t.asset, index)).toBe(t.ict.id);
    expect(index.definitionGroups.get(t.office.id)).toBeNull();
    expect(await prisma.asset.findUniqueOrThrow({ where: { id: t.asset.id } })).toEqual(t.asset);
    expect(await prisma.auditEvent.count({ where: { entityId: t.printers.id, action: "ASSET_CATEGORY_UPDATED" } })).toBe(1);
  });

  it("moves one asset by its category only, keeping its details", async () => {
    const t = await ready();
    await move.moveAssetsToCategory(t.by, { assets: [t.asset], categoryId: t.laptops.id, category: "COMPUTER_EQUIPMENT", registerName: "ICT" });
    const after = await prisma.asset.findUniqueOrThrow({ where: { id: t.asset.id } });
    expect(after).toEqual({ ...t.asset, categoryDefinitionId: t.laptops.id, category: "COMPUTER_EQUIPMENT", updatedAt: after.updatedAt });
    expect(await prisma.auditEvent.count({ where: { entityId: t.asset.id, action: "ASSET_MOVED_REGISTER" } })).toBe(1);
  });

  it("moves nothing when one of the assets changed meanwhile", async () => {
    const t = await ready();
    const second = await prisma.asset.create({
      data: { organizationId: t.organizationId, assetNumber: `B${t.asset.assetNumber}`, assetType: "PRINTER", category: "OFFICE_EQUIPMENT", categoryDefinitionId: t.office.id } as never,
    });
    const stale = { ...second, categoryDefinitionId: t.printers.id };
    await expect(
      move.moveAssetsToCategory(t.by, { assets: [t.asset, stale], categoryId: t.laptops.id, category: "COMPUTER_EQUIPMENT", registerName: "ICT" }),
    ).rejects.toThrow(move.MoveRefusal);
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: t.asset.id } })).categoryDefinitionId).toBe(t.printers.id);
  });

  it("someone who manages one register only cannot take from, or give to, another", async () => {
    const t = await ready();
    await prisma.assetAccessGrant.create({ data: { organizationId: t.organizationId, userId: t.user.id, actions: [...REGISTER_LEVEL_ACTIONS.MANAGE], managementGroupIds: [t.ict.id] } });
    const index = await authz.loadAssetGroupIndex(t.organizationId);
    const grants = await authz.loadStoredGrants(t.organizationId, { userId: t.user.id, employeeId: null, roleCodes: [] } as never, index.departmentParents);
    const inIct = { ...t.asset, category: "COMPUTER_EQUIPMENT", categoryDefinitionId: t.laptops.id };
    expect(scope.canMoveAsset(grants, "edit", t.asset, inIct, index)).toBe(false);
    expect(scope.canMoveAsset(grants, "edit", inIct, t.asset, index)).toBe(false);
    expect(scope.canMoveAsset(grants, "edit", inIct, inIct, index)).toBe(true);
  });
});
