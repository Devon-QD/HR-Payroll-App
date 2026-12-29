/** Retirements against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("no longer used (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("@/src/modules/assets/services/asset-disposal");
  let data: typeof import("./get-disposals");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    service = await import("@/src/modules/assets/services/asset-disposal");
    data = await import("./get-disposals");
  });

  async function ready() {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Retire ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `r-${code}@example.test`, firstName: "Re", lastName: "Tire" } });
    const department = await prisma.department.create({ data: { organizationId, code: `D${code}`, name: "Finance" } });
    const employee = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Holder", employmentType: "PERMANENT", hireDate: new Date("2020-01-01"), departmentId: department.id } });
    const asset = (n: number, over: object = {}) => prisma.asset.create({ data: { organizationId, assetNumber: `R${n}-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", ...over } as never });
    const log = (action: string, entityId: string, newValues: object, oldValues: object = {}, at = new Date()) =>
      prisma.auditEvent.create({ data: { organizationId, userId: user.id, moduleKey: "assets", action, entityType: "Asset", entityId, description: action, newValues, oldValues, createdAt: at } });
    return { organizationId, user, department, employee, asset, log };
  }
  const on = new Date("2026-05-03T00:00:00.000Z");

  it("keeps the reason, the money on the asset itself, and the holder's department", async () => {
    const t = await ready();
    const laptop = await t.asset(1, { assignedEmployeeId: t.employee.id, status: "ASSIGNED" });
    const dock = await t.asset(2, { parentAssetId: laptop.id });
    await prisma.$transaction((tx) => service.recordDisposal(tx, { organizationId: t.organizationId, assetIds: [laptop.id, dock.id], status: "RETIRED", on, userId: t.user.id, details: { reason: "TOO_OLD", outcome: "SOLD", proceeds: "250.50", note: null } }));
    const found = await data.loadDisposals(t.organizationId, [laptop, dock].map((a) => ({ id: a.id, status: "RETIRED" })));
    expect(found.get(laptop.id)).toMatchObject({ on: "2026-05-03", reason: "TOO_OLD", outcome: "SOLD", proceeds: 250.5, currency: "TTD", department: { name: "Finance" } });
    expect(found.get(dock.id)).toMatchObject({ reason: "TOO_OLD", proceeds: null, department: null });
  });

  it("ends the record when it is back in use, and keeps one standing record", async () => {
    const t = await ready();
    const laptop = await t.asset(1);
    const retire = (reason: "DAMAGED" | "TOO_SLOW") => prisma.$transaction((tx) => service.recordDisposal(tx, { organizationId: t.organizationId, assetIds: [laptop.id], status: "RETIRED", on, userId: t.user.id, details: { reason, outcome: "PARTS" } }));
    await retire("DAMAGED");
    await prisma.$transaction((tx) => service.endDisposal(tx, { organizationId: t.organizationId, assetIds: [laptop.id], userId: t.user.id }));
    expect((await data.loadDisposals(t.organizationId, [{ id: laptop.id, status: "RETIRED" }])).size).toBe(0);
    await retire("DAMAGED");
    await retire("TOO_SLOW");
    expect((await data.loadDisposals(t.organizationId, [{ id: laptop.id, status: "RETIRED" }])).get(laptop.id)!.reason).toBe("TOO_SLOW");
    expect(await prisma.assetDisposal.count({ where: { assetId: laptop.id, reversedAt: null } })).toBe(1);
    expect(await prisma.assetDisposal.count({ where: { assetId: laptop.id } })).toBe(3);
  });

  it("reads an older retirement from the log, with its paired items", async () => {
    const t = await ready();
    const [desk, screen] = [await t.asset(1), await t.asset(2)];
    await t.log("ASSET_DISPOSED", desk.id, { status: "RETIRED", disposedAt: "2025-02-01", notes: "Old", childAssetIds: [screen.id] }, { assignedEmployeeId: t.employee.id });
    const found = await data.loadDisposals(t.organizationId, [desk, screen].map((a) => ({ id: a.id, status: "RETIRED" })));
    for (const a of [desk, screen]) expect(found.get(a.id)).toMatchObject({ on: "2025-02-01", reason: null, note: "Old", department: { name: "Finance" } });
  });

  it("uses the last one, and nothing from before it was put back in use", async () => {
    const t = await ready();
    const [back, again, other] = [await t.asset(1), await t.asset(2), await t.asset(3)];
    const at = (n: number) => new Date(Date.UTC(2025, 0, n));
    for (const a of [back, again]) {
      await t.log("ASSET_DISPOSED", a.id, { status: "RETIRED", disposedAt: "2025-01-01" }, {}, at(1));
      await t.log("ASSET_REINSTATED", a.id, { status: "AVAILABLE" }, {}, at(2));
    }
    await t.log("ASSET_RETURNED", again.id, { nextStatus: "RETIRED", returnedAt: "2025-01-03" }, {}, at(3));
    // The log says lost, the register says retired: the date is not clear, so none is used.
    await t.log("ASSET_DISPOSED", other.id, { status: "LOST", disposedAt: "2025-01-01" }, {}, at(1));
    const found = await data.loadDisposals(t.organizationId, [back, again, other].map((a) => ({ id: a.id, status: "RETIRED" })));
    expect([...found.keys()]).toEqual([again.id]);
    expect(found.get(again.id)!.on).toBe("2025-01-03");
  });
});
