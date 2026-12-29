import { beforeAll, describe, expect, it, vi } from "vitest";

import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("registers whose managers are all leaving (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let data: typeof import("./get-leaving-managers");
  let access: typeof import("../authz/get-asset-access");
  let kits: typeof import("../../inventory/data/get-starter-kits");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    data = await import("./get-leaving-managers");
    access = await import("../authz/get-asset-access");
    kits = await import("../../inventory/data/get-starter-kits");
  });

  it("speaks up once nobody lasting is left, and cover does not count as staying", async () => {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Lea ${stamp}`, code: `L${stamp}` } })).id;
    const department = await prisma.department.create({ data: { organizationId, name: `ICT ${stamp}` } });
    const register = await prisma.assetManagementGroup.create({ data: { organizationId, code: `I${stamp}`, name: "ICT" } });
    let n = 0;
    const person = async (departmentId: string | null) => {
      n += 1;
      const employee = await prisma.employee.create({
        data: { organizationId, departmentId, employeeNumber: `L${stamp}${n}`, firstName: `P${n}`, lastName: "Test", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") } as never,
      });
      const user = await prisma.user.create({ data: { organizationId, email: `l${n}-${stamp}@example.test`, firstName: `P${n}`, lastName: "Test", employeeId: employee.id } as never });
      return { userId: user.id, employeeId: employee.id };
    };
    const give = (more: Record<string, unknown>) =>
      prisma.assetAccessGrant.create({ data: { organizationId, actions: [...REGISTER_LEVEL_ACTIONS.MANAGE], managementGroupIds: [register.id], ...more } as never });
    const leaves = (employeeId: string, day: string) => prisma.employeeOffboardingCase.create({ data: { organizationId, employeeId, lastWorkingDate: new Date(day) } });
    const load = async () => (await data.getLeavingManagers({ organizationId, groups: await access.loadAssetGroupIndex(organizationId) } as never)).get(register.id);

    const named = await person(null);
    const inDepartment = await person(department.id);
    const cover = await person(null);
    await give({ userId: named.userId });
    await give({ subjectDepartmentId: department.id });
    await give({ userId: cover.userId, effectiveUntil: new Date(Date.now() + 86_400_000) });
    expect(await load()).toBeUndefined();
    await leaves(named.employeeId, "2027-02-28");
    expect(await load()).toBeUndefined();
    const second = await leaves(inDepartment.employeeId, "2027-01-31");
    expect(await load()).toEqual({ names: ["P1 Test", "P2 Test"], lastDay: "2027-02-28" });
    await prisma.employeeOffboardingCase.update({ where: { id: second.id }, data: { status: "CANCELLED" } });
    expect(await load()).toBeUndefined();
  });

  it("a kit follows merged items, includes the kinds under a kind, and drops what is no longer used", async () => {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Kit ${stamp}`, code: `K${stamp}` } })).id;
    const unit = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } as never });
    const category = await prisma.inventoryCategory.create({ data: { organizationId, name: "Stationery" } });
    const item = (name: string, more: Record<string, unknown> = {}) =>
      prisma.inventoryItem.create({ data: { organizationId, categoryId: category.id, baseUnitId: unit.id, sku: `${name}${stamp}`, name, ...more } as never });
    const pen = await item("Pen");
    const old = await item("Biro", { status: "ARCHIVED", mergedIntoId: pen.id });
    const gone = await item("Ruler", { status: "ARCHIVED" });
    const laptops = await prisma.assetCategoryDefinition.create({ data: { organizationId, code: `LT${stamp}`, name: "Laptops" } });
    const small = await prisma.assetCategoryDefinition.create({ data: { organizationId, code: `SM${stamp}`, name: "Small laptops", parentId: laptops.id } });
    await prisma.inventoryStarterKit.create({
      data: { organizationId, name: "Office", lines: [{ kind: "asset", id: laptops.id, quantity: 1 }, { kind: "item", id: old.id, quantity: 2 }, { kind: "item", id: gone.id, quantity: 1 }] },
    });
    const [kit] = await kits.getStarterKits(organizationId);
    expect(kit!.items).toEqual([{ itemId: pen.id, name: "Pen", quantity: 2, unit: "Each" }]);
    expect(kit!.equipment).toEqual([{ categoryId: laptops.id, name: "Laptops", categoryIds: [laptops.id, small.id], quantity: 1 }]);
  });
});
