import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "", organizationId: "", permissions: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); }, notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/src/lib/request-memo", () => ({ requestCache: (fn: unknown) => fn }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({ ipAddress: null, userAgent: null, clientHostName: null }) }));
vi.mock("@/src/modules/admin/lib/feature-control", () => ({ isFeatureEnabled: async () => true }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => {
  const can = (code: string) => session.permissions.includes(code);
  const read = async () => ({ userId: session.userId, employeeId: null, roleCodes: [], permissions: session.permissions, can, canAny: (...codes: string[]) => codes.some(can) });
  return { getUserCapabilities: read, requireCapability: read };
});

describe.skipIf(!process.env.HR_TEST_DATABASE_URL)("what belongs to a register (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let actions: typeof import("./save-register-kinds");
  let data: typeof import("../data/get-register-kinds");
  let gate: typeof import("../authz/get-asset-access");
  let t: Awaited<ReturnType<typeof ready>>;

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    [actions, data, gate] = await Promise.all([import("./save-register-kinds"), import("../data/get-register-kinds"), import("../authz/get-asset-access")]);
  });
  beforeEach(async () => {
    t = await ready();
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Kinds ${stamp}`, code: `K${stamp}` } })).id;
    const register = (code: string, name: string) => prisma.assetManagementGroup.create({ data: { organizationId, code, name } });
    const [ict, stationery, furniture] = [await register("ICT", "ICT"), await register("STATIONARY", "Stationary"), await register("FURNITURE", "Furniture")];
    const kind = (code: string, parentId: string | null, managementGroupId: string | null) => prisma.assetCategoryDefinition.create({ data: { organizationId, code, name: code, parentId, managementGroupId } });
    const office = await kind("OFFICE_EQUIPMENT", null, null);
    const copiers = await kind("COPIERS", office.id, null);
    const shredders = await kind("SHREDDERS", office.id, null);
    const laptops = await kind("LAPTOPS", null, ict.id);
    const toner = await prisma.inventoryCategory.create({ data: { organizationId, name: "Toner", managementGroupId: ict.id } });
    const userId = (await prisma.user.create({ data: { organizationId, email: `k-${stamp}@example.test`, firstName: "Kin", lastName: "Ds" } as never })).id;
    const as = (permissions: string[]) => Object.assign(session, { userId, organizationId, permissions });
    as(["assets.view", "assets.manage", "inventory.view", "inventory.items.manage"]);
    return { organizationId, ict, stationery, furniture, office, copiers, shredders, laptops, toner, as };
  }

  const read = async () => data.getRegisterKinds((await gate.getAssetAccess())!);
  const change = (registerId: string, over: Record<string, unknown>) =>
    JSON.stringify({ registerId, equipment: { add: [], remove: [] }, supplies: { add: [], remove: [], styles: [] }, seen: {}, every: {}, ...over });
  const groupOf = async (id: string) => (await prisma.assetCategoryDefinition.findUniqueOrThrow({ where: { id } })).managementGroupId;

  it("fills only the gaps that were chosen, once", async () => {
    const before = await read();
    expect(before.suggestions.map((one) => [one.registerName, one.names])).toEqual([["Stationary", ["Paper", "Stationery"]], ["Furniture", ["SHREDDERS"]], ["ICT", ["COPIERS"]]]);
    const keys = before.suggestions.filter((one) => one.registerName !== "Furniture").map((one) => one.key);
    expect((await actions.applyRegisterSuggestions(keys)).ok).toBe(true);
    await actions.applyRegisterSuggestions(keys);

    expect(await groupOf(t.copiers.id)).toBe(t.ict.id);
    expect(await groupOf(t.shredders.id)).toBeNull();
    const paper = await prisma.inventoryCategory.findMany({ where: { organizationId: t.organizationId, name: "Paper" } });
    expect(paper).toMatchObject([{ managementGroupId: t.stationery.id, issueStyle: "SELF_SERVE" }]);
    const after = await read();
    expect(after.suggestions.map((one) => one.registerName)).toEqual(["Furniture"]);
    expect(after.supplies.find((one) => one.name === "Pens and markers")).toMatchObject({ registerId: t.stationery.id, style: "SELF_SERVE" });
    expect(await prisma.inventoryCategory.findUniqueOrThrow({ where: { id: t.toner.id } })).toMatchObject({ managementGroupId: t.ict.id, issueStyle: null });
    expect(await prisma.auditEvent.count({ where: { organizationId: t.organizationId, action: "ASSET_REGISTER_KINDS_CHANGED" } })).toBe(2);
  });

  it("counts only the stock in use", async () => {
    const unit = await prisma.inventoryUnit.create({ data: { organizationId: t.organizationId, code: "EA", name: "Each" } });
    for (const status of ["ACTIVE", "ARCHIVED"] as const) {
      await prisma.inventoryItem.create({ data: { organizationId: t.organizationId, sku: status, name: status, categoryId: t.toner.id, baseUnitId: unit.id, status } });
    }
    expect((await read()).supplies.find((one) => one.id === t.toner.id)?.count).toBe(1);
  });

  it("moves a kind, sets how supplies are given out, and refuses a stale screen", async () => {
    const move = change(t.furniture.id, {
      equipment: { add: [t.laptops.id], remove: [] },
      supplies: { add: [t.toner.id], remove: [], styles: [{ id: t.toner.id, style: "SELF_SERVE" }] },
      seen: { [t.laptops.id]: t.ict.id, [t.toner.id]: t.ict.id },
    });
    expect(await actions.saveRegisterKinds(move)).toEqual({ ok: true, message: "Saved what belongs to Furniture." });
    expect(await groupOf(t.laptops.id)).toBe(t.furniture.id);
    expect(await prisma.inventoryCategory.findUniqueOrThrow({ where: { id: t.toner.id } })).toMatchObject({ managementGroupId: t.furniture.id, issueStyle: "SELF_SERVE" });
    const again = await actions.saveRegisterKinds(change(t.ict.id, { equipment: { add: [t.laptops.id], remove: [] }, seen: { [t.laptops.id]: t.ict.id } }));
    expect(again.ok).toBe(false);
    expect(again.message).toContain("Someone else changed");
    expect(await groupOf(t.laptops.id)).toBe(t.furniture.id);
  });

  it("needs the right to set up registers, and to set up stock for supplies", async () => {
    const supplies = change(t.stationery.id, { supplies: { add: [t.toner.id], remove: [], styles: [] }, seen: { [t.toner.id]: t.ict.id } });
    t.as(["assets.view", "assets.manage"]);
    expect((await read()).suggestions.map((one) => one.type)).toEqual(["equipment", "equipment"]);
    expect((await actions.saveRegisterKinds(supplies)).ok).toBe(false);
    t.as(["assets.view", "inventory.view", "inventory.items.manage"]);
    expect((await actions.saveRegisterKinds(supplies)).ok).toBe(false);
    expect((await actions.applyRegisterSuggestions([`equipment:${t.ict.id}`])).ok).toBe(false);
    expect((await prisma.inventoryCategory.findUniqueOrThrow({ where: { id: t.toner.id } })).managementGroupId).toBe(t.ict.id);
  });
});
