import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";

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

describe.skipIf(!process.env.HR_TEST_DATABASE_URL)("register people and stock (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let gate: typeof import("./inventory-access");
  let stock: typeof import("./get-inventory");
  let moves: typeof import("./get-movements");
  let counts: typeof import("./get-stocktakes");
  let post: typeof import("../actions/post-movements");
  let countActions: typeof import("../actions/manage-stocktakes");
  let settings: typeof import("../actions/manage-settings");
  let t: Awaited<ReturnType<typeof ready>>;
  const idle = { status: "idle" } as never;
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    [gate, stock, moves, counts, post, countActions, settings] = await Promise.all([
      import("./inventory-access"), import("./get-inventory"), import("./get-movements"), import("./get-stocktakes"),
      import("../actions/post-movements"), import("../actions/manage-stocktakes"), import("../actions/manage-settings"),
    ]);
  });
  beforeEach(async () => {
    t = await ready();
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Stock ${stamp}`, code: `S${stamp}` } })).id;
    const [ict, fac] = await Promise.all(["ICT", "FAC"].map((name) => prisma.assetManagementGroup.create({ data: { organizationId, code: `${name}${stamp}`, name } })));
    const toner = await prisma.inventoryCategory.create({ data: { organizationId, name: "Toner", managementGroupId: ict.id } });
    const soap = await prisma.inventoryCategory.create({ data: { organizationId, name: "Soap", managementGroupId: fac.id } });
    const unit = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const item = (name: string, categoryId: string) => prisma.inventoryItem.create({ data: { organizationId, sku: `${name}${stamp}`, name, categoryId, baseUnitId: unit.id } });
    const [cyan, handSoap] = [await item("Cyan", toner.id), await item("Hand soap", soap.id)];
    const place = await prisma.location.create({ data: { organizationId, name: `Store ${stamp}`, code: `L${stamp}`, locationType: "STORE" } as never });
    await prisma.inventoryLocationSetting.create({ data: { organizationId, locationId: place.id, holdsStock: true, isDefault: true } });
    const user = async (level?: "VIEW" | "MANAGE") => {
      const row = await prisma.user.create({ data: { organizationId, email: `s-${stamp}-${level ?? "none"}-${Math.random()}@example.test`, firstName: "St", lastName: "Ock" } as never });
      if (level) await prisma.assetAccessGrant.create({ data: { organizationId, userId: row.id, actions: [...REGISTER_LEVEL_ACTIONS[level]], managementGroupIds: [ict.id] } });
      return row.id;
    };
    const as = (userId: string, permissions: string[] = []) => Object.assign(session, { userId, organizationId, permissions });
    const receive = (items: string[], key: string) =>
      post.postMovement(idle, form({ kind: "receive", occurredOn: "2026-12-01", toLocationId: place.id, formKey: key, lines: JSON.stringify(items.map((itemId) => ({ itemId, unitId: unit.id, quantity: "5", unitCost: "10" }))) }));
    const admin = await user();
    const roles = ["inventory.view", "inventory.cost.view", "inventory.receive", "inventory.issue", "inventory.stocktake", "inventory.stocktake.approve", "inventory.items.manage"];
    return { organizationId, ict, fac, toner, soap, cyan, handSoap, unit, place, user, as, receive, admin, roles };
  }

  it("a manager receives and sees their register's stock, and nothing else", async () => {
    t.as(await t.user("MANAGE"));
    expect(await t.receive([t.cyan.id], "a")).toMatchObject({ status: "success" });
    const refused = await t.receive([t.cyan.id, t.handSoap.id], "b");
    expect(refused.status).toBe("error");
    expect(await prisma.inventoryTransaction.count({ where: { organizationId: t.organizationId } })).toBe(1);

    const access = (await gate.getStockAccess())!;
    const within = access.within("inventory.view");
    const register = await stock.getRegister(t.organizationId, {}, within);
    expect(register.rows.map((row) => row.name)).toEqual(["Cyan"]);
    expect(register.categories.map((c) => c.name)).toEqual(["Toner"]);
    expect(await stock.getItemDetail(t.organizationId, t.handSoap.id, within)).toBeNull();
    const options = await moves.getMovementOptions(t.organizationId, "issue", { within, visibleAssets: {} });
    expect(options.items.map((i) => i.name)).toEqual(["Cyan"]);
    // Pages and reports that do not narrow stay closed to them.
    expect(await gate.getInventoryAccess()).toBeNull();
    expect((await gate.requireInventoryActor("inventory.issue")).ok).toBe(false);
  });

  it("a delivery with both kinds shows only their lines, and its papers stay closed", async () => {
    t.as(t.admin, t.roles);
    expect(await t.receive([t.cyan.id, t.handSoap.id], "mixed")).toMatchObject({ status: "success" });
    expect(await t.receive([t.handSoap.id], "soap")).toMatchObject({ status: "success" });
    t.as(await t.user("MANAGE"));
    const within = (await gate.getStockAccess())!.within("inventory.view");
    const list = await moves.listMovements(t.organizationId, {}, 200, within);
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0].summary).toBe("Cyan × 5");
    expect((await moves.listMovements(t.organizationId, { q: "soap" }, 200, within)).total).toBe(0);
    const one = await moves.getMovement(t.organizationId, list.rows[0].id, within);
    expect(one?.lines.map((l) => l.item.name)).toEqual(["Cyan"]);
    expect(one?.hiddenLines).toBe(1);
    expect(one?.totalValue).toBe(50);
    expect(await moves.movementIsWithin(t.organizationId, list.rows[0].id, within)).toBe(false);
  });

  it("someone who only views cannot record stock or see cost", async () => {
    t.as(await t.user("VIEW"));
    const access = (await gate.getStockAccess())!;
    expect(access.canFor("inventory.view", t.toner.id)).toBe(true);
    expect(access.canFor("inventory.view", t.soap.id)).toBe(false);
    for (const p of ["inventory.cost.view", "inventory.issue", "inventory.receive", "inventory.stocktake"] as const) expect(access.can(p)).toBe(false);
    expect((await t.receive([t.cyan.id], "v")).status).toBe("error");
  });

  it("a manager counts only their stock, and cannot approve or touch another count", async () => {
    t.as(t.admin, t.roles);
    await t.receive([t.cyan.id, t.handSoap.id], "stock");
    t.as(await t.user("MANAGE"));
    expect((await countActions.startCount(idle, form({ title: "Soap", categoryIds: t.soap.id }))).status).toBe("error");
    expect(await countActions.startCount(idle, form({ title: "Mine" }))).toMatchObject({ status: "success" });
    const within = (await gate.getStockAccess())!.within("inventory.stocktake");
    const [mine] = await counts.listStocktakes(t.organizationId, within);
    expect(mine.lines).toBe(1);
    expect((await countActions.addFoundItem(idle, form({ stocktakeId: mine.id, itemId: t.handSoap.id, locationId: t.place.id, counted: "1" }))).status).toBe("error");
    expect((await countActions.decideCount(idle, form({ stocktakeId: mine.id, decision: "approve" }))).status).toBe("error");
    expect(await countActions.decideCount(idle, form({ stocktakeId: mine.id, decision: "cancel", note: "Done" }))).toMatchObject({ status: "success" });

    t.as(t.admin, t.roles);
    expect(await countActions.startCount(idle, form({ title: "All" }))).toMatchObject({ status: "success" });
    const all = (await counts.listStocktakes(t.organizationId)).find((c) => c.title === "All")!;
    expect(all.lines).toBe(2);
    t.as(await t.user("MANAGE"));
    expect(await counts.getStocktake(t.organizationId, all.id, within)).toBeNull();
    expect((await countActions.decideCount(idle, form({ stocktakeId: all.id, decision: "cancel", note: "No" }))).status).toBe("error");
  });

  it("nobody loses access: a stock role still reaches everything", async () => {
    t.as(t.admin, t.roles);
    const access = (await gate.getStockAccess())!;
    for (const p of t.roles) expect(access.within(p as never)).toBeNull();
    expect((await stock.getRegister(t.organizationId, {}, access.within("inventory.view"))).rows).toHaveLength(2);
    t.as(await t.user());
    expect(await gate.getStockAccess()).toBeNull();
  });

  it("only someone who sets up registers may change who looks after stock", async () => {
    const save = () => settings.saveCategory(idle, form({ id: t.soap.id, name: "Soap", isActive: "on", managementGroupId: t.ict.id }));
    t.as(t.admin, t.roles);
    expect((await save()).status).toBe("error");
    // Saving the name without the box keeps the register.
    expect(await settings.saveCategory(idle, form({ id: t.soap.id, name: "Soaps", isActive: "on" }))).toMatchObject({ status: "success" });
    expect((await prisma.inventoryCategory.findUniqueOrThrow({ where: { id: t.soap.id } })).managementGroupId).toBe(t.fac.id);
    t.as(t.admin, [...t.roles, "assets.manage"]);
    expect(await save()).toMatchObject({ status: "success" });
    expect((await prisma.inventoryCategory.findUniqueOrThrow({ where: { id: t.soap.id } })).managementGroupId).toBe(t.ict.id);
  });
});
