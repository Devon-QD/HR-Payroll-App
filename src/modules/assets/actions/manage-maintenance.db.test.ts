/** Who may repair, against a THROW-AWAY migrated database. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";

const session = vi.hoisted(() => ({ userId: "", organizationId: "", permissions: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/src/lib/request-memo", () => ({ requestCache: (fn: unknown) => fn }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({ ipAddress: null, userAgent: null, clientHostName: null }) }));
vi.mock("@/src/modules/admin/lib/feature-control", () => ({ isFeatureEnabled: async () => true }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => session.organizationId, getDefaultOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => {
  const who = async () => ({ userId: session.userId, employeeId: null, roleCodes: [], permissions: session.permissions, can: (p: string) => session.permissions.includes(p), canAny: (...p: string[]) => p.some((x) => session.permissions.includes(x)) });
  return { getUserCapabilities: who, requireCapability: who, requireActor: async () => ({ ok: true, actor: await who() }) };
});
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("repairs only (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let actions: typeof import("./manage-maintenance");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    actions = await import("./manage-maintenance");
  });

  it("sends, records back and services, never touching a cost or deleting; view only does nothing", async () => {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Fix ${code}` } })).id;
    const register = await prisma.assetManagementGroup.create({ data: { organizationId, code: `I${code}`, name: "ICT" } });
    const category = await prisma.assetCategoryDefinition.create({ data: { organizationId, code: `C${code}`, name: "Laptops", managementGroupId: register.id } as never });
    const laptop = await prisma.asset.create({ data: { organizationId, assetNumber: `L-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", categoryDefinitionId: category.id } as never });
    const as = async (level: "VIEW" | "REPAIR" | "MANAGE") => {
      const user = await prisma.user.create({ data: { organizationId, email: `${level}-${code}@example.test`, firstName: level, lastName: "User" } });
      await prisma.assetAccessGrant.create({ data: { organizationId, userId: user.id, actions: [...REGISTER_LEVEL_ACTIONS[level]], managementGroupIds: [register.id] } });
      return () => void Object.assign(session, { userId: user.id, organizationId, permissions: [] });
    };
    const [viewer, repairer, manager] = [await as("VIEW"), await as("REPAIR"), await as("MANAGE")];
    const form = (values: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ assetId: laptop.id, ...values })) data.set(key, value);
      return data;
    };
    const idle = { status: "idle", message: "" } as const;
    const today = "2026-12-01";
    const send = () => actions.sendAssetForRepair(idle, form({ fault: "Cracked", sentOn: today }));

    viewer();
    expect((await send()).status).toBe("error");
    repairer();
    expect(await send()).toMatchObject({ status: "success" });
    expect(await actions.assetBackFromRepair(idle, form({ result: "FIXED", backOn: today, done: "Screen", cost: "500" }))).toMatchObject({ status: "success" });
    const visit = await prisma.assetMaintenance.findFirstOrThrow({ where: { assetId: laptop.id } });
    expect(visit.cost).toBeNull();

    const edit = (more: Record<string, string>) => actions.updateMaintenance(idle, form({ id: visit.id, kind: "REPAIR", title: "New screen", performedOn: today, ...more }));
    manager();
    expect(await edit({ cost: "850" })).toMatchObject({ status: "success" });
    repairer();
    expect(await edit({ cost: "1" })).toMatchObject({ status: "success" });
    expect(Number((await prisma.assetMaintenance.findUniqueOrThrow({ where: { id: visit.id } })).cost)).toBe(850);
    expect((await actions.deleteMaintenance(idle, form({ id: visit.id }))).status).toBe("error");
    expect(await prisma.assetMaintenance.count({ where: { id: visit.id } })).toBe(1);
  });
});
