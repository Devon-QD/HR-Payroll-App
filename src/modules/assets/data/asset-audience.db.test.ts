import { beforeAll, describe, expect, it } from "vitest";

import { REGISTER_LEVEL_ACTIONS, type RegisterLevel } from "@/src/modules/assets/lib/asset-registers";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("access given to a department (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let audience: typeof import("./asset-audience");
  let access: typeof import("../authz/get-asset-access");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    audience = await import("./asset-audience");
    access = await import("../authz/get-asset-access");
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Reg ${stamp}`, code: `R${stamp}` } })).id;
    const facilities = await prisma.department.create({ data: { organizationId, name: `Facilities ${stamp}` } });
    const cleaning = await prisma.department.create({ data: { organizationId, name: `Cleaning ${stamp}`, parentId: facilities.id } });
    const finance = await prisma.department.create({ data: { organizationId, name: `Finance ${stamp}` } });
    const register = await prisma.assetManagementGroup.create({ data: { organizationId, code: `F${stamp}`, name: "Furniture" } });
    const category = await prisma.assetCategoryDefinition.create({ data: { organizationId, code: `C${stamp}`, name: "Chairs", managementGroupId: register.id } as never });
    let n = 0;
    const person = async (departmentId: string, more: Record<string, unknown> = {}) => {
      n += 1;
      const employee = await prisma.employee.create({
        data: { organizationId, departmentId, employeeNumber: `E${stamp}${n}`, firstName: `P${n}`, lastName: "Test", employmentType: "PERMANENT", hireDate: new Date("2020-01-01"), ...more } as never,
      });
      const user = await prisma.user.create({ data: { organizationId, email: `p${n}-${stamp}@example.test`, firstName: `P${n}`, lastName: "Test", employeeId: employee.id } as never });
      return { userId: user.id, employeeId: employee.id, roleCodes: [] as string[] };
    };
    const give = (subject: Record<string, string>, level: RegisterLevel) =>
      prisma.assetAccessGrant.create({ data: { organizationId, ...subject, actions: [...REGISTER_LEVEL_ACTIONS[level]], managementGroupIds: [register.id] } });
    const chair = { category: "FURNITURE", categoryDefinitionId: category.id, locationId: null, responsibleDepartmentId: null };
    const sources = async (who: { userId: string; employeeId: string; roleCodes: string[] }) => {
      const index = await access.loadAssetGroupIndex(organizationId);
      return (await access.loadStoredGrants(organizationId, who as never, index.departmentParents)).map((grant) => grant.source);
    };
    return { organizationId, facilities, cleaning, finance, person, give, chair, sources };
  }

  it("reaches the department and those inside it, and stops when someone moves or leaves", async () => {
    const t = await ready();
    const [boss, cleaner, accountant, left, board] = [
      await t.person(t.facilities.id),
      await t.person(t.cleaning.id),
      await t.person(t.finance.id),
      await t.person(t.facilities.id, { employmentStatus: "TERMINATED" }),
      await t.person(t.facilities.id, { workforceCategory: "BOARD" }),
    ];
    await t.give({ subjectDepartmentId: t.facilities.id }, "MANAGE");

    expect(await t.sources(boss)).toEqual(["department"]);
    expect(await t.sources(cleaner)).toEqual(["department"]);
    for (const who of [accountant, left, board]) expect(await t.sources(who)).toEqual([]);
    const who = await audience.loadAssetAudience(t.organizationId);
    expect(who("edit", t.chair).map((user) => user.id).sort()).toEqual([boss.userId, cleaner.userId].sort());

    await prisma.employee.update({ where: { id: cleaner.employeeId }, data: { departmentId: t.finance.id } });
    expect(await t.sources(cleaner)).toEqual([]);
  });

  it("alerts go to managers of that register, not to people who only view it", async () => {
    const t = await ready();
    const manager = await t.person(t.finance.id);
    const viewer = await t.person(t.finance.id);
    await t.give({ userId: manager.userId }, "MANAGE");
    await t.give({ userId: viewer.userId }, "VIEW");
    const who = await audience.loadAssetAudience(t.organizationId);
    expect(who("edit", t.chair).map((user) => user.id)).toEqual([manager.userId]);
    expect(who("view", t.chair)).toHaveLength(2);
    expect(who("edit", { ...t.chair, categoryDefinitionId: null, category: "COMPUTER_EQUIPMENT" })).toEqual([]);
  });

  it("the database refuses access for two subjects, or none", async () => {
    const t = await ready();
    const someone = await t.person(t.finance.id);
    await expect(t.give({ userId: someone.userId, subjectDepartmentId: t.finance.id }, "VIEW")).rejects.toThrow();
    await expect(t.give({}, "VIEW")).rejects.toThrow();
  });
});
