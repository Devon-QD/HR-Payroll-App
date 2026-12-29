/** Out for repair and back, against a THROW-AWAY migrated database. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("repairs (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let svc: typeof import("./repairs");
  let custody: typeof import("./assign-asset");
  let returns: typeof import("./return-asset");
  let reads: typeof import("@/src/modules/assets/data/get-repairs");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    svc = await import("./repairs");
    custody = await import("./assign-asset");
    returns = await import("./return-asset");
    reads = await import("@/src/modules/assets/data/get-repairs");
  });

  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const access = { can: () => true, canOn: () => true, canMove: () => true, canEverywhere: () => true, where: () => ({}) } as never;
  const audit = { ipAddress: null, userAgent: null, clientHostName: null };
  const sent = { fault: "Screen cracked", supplierName: "Massy Technologies", reference: "J-9", sentOn: "2026-12-01", dueBackOn: "2026-12-10" };
  const back = { result: "FIXED" as const, backOn: "2026-12-12", done: "New screen", cost: 850, condition: "GOOD" };

  async function ready() {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Repair ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `r-${code}@example.test`, firstName: "Re", lastName: "Pair" } });
    const employee = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Taker", employmentType: "PERMANENT", hireDate: day("2020-01-01") } });
    const asset = await prisma.asset.create({ data: { organizationId, assetNumber: `R-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", status: "AVAILABLE" } as never });
    const actor = { organizationId, userId: user.id };
    const give = () => custody.assignAssetCustody({ organizationId, access, actorUserId: user.id, assetId: asset.id, assigneeKind: "employee", employeeId: employee.id, locationId: null, notes: null, assignedAt: day("2026-11-01"), originalAssignedOn: null, originalAssignedPrecision: null, expectedReturnAt: null, previousReturnedAt: null, assignmentType: "ISSUE", audit });
    const takeBack = () => returns.executeAssetReturn({ organizationId, access, actorUserId: user.id, assetId: asset.id, returnedAt: day("2026-12-05"), nextStatus: "AVAILABLE", notes: null, audit });
    const now = () => prisma.asset.findUniqueOrThrow({ where: { id: asset.id } });
    const repair = () => prisma.assetRepair.findFirstOrThrow({ where: { assetId: asset.id }, orderBy: { createdAt: "desc" } });
    return { organizationId, employee, asset, actor, give, takeBack, now, repair };
  }

  it("goes out, stays with its holder, and comes back with its cost recorded once", async () => {
    const t = await ready();
    expect(await t.give()).toMatchObject({ ok: true });
    expect(await svc.sendForRepair(t.actor, t.asset.id, sent)).toMatchObject({ ok: true });
    expect(await svc.sendForRepair(t.actor, t.asset.id, sent)).toMatchObject({ ok: false });
    expect(await t.now()).toMatchObject({ status: "IN_REPAIR", assignedEmployeeId: t.employee.id });
    expect((await reads.listRepairsOut(t.organizationId, {})).map((r) => [r.supplier, r.dueBackOn])).toEqual([["Massy Technologies", "2026-12-10"]]);

    expect(await svc.backFromRepair(t.actor, t.asset.id, { ...back, backOn: "2026-11-30" })).toMatchObject({ ok: false });
    expect(await svc.backFromRepair(t.actor, t.asset.id, back)).toMatchObject({ ok: true });
    expect(await t.now()).toMatchObject({ status: "ASSIGNED", assignedEmployeeId: t.employee.id, condition: "GOOD" });
    const visit = await prisma.assetMaintenance.findFirstOrThrow({ where: { assetId: t.asset.id }, include: { supplier: true } });
    expect([visit.title, Number(visit.cost), visit.supplier?.name, visit.notes]).toEqual(["New screen", 850, "Massy Technologies", "Fault: Screen cracked"]);
    expect(await t.repair()).toMatchObject({ result: "FIXED", maintenanceId: visit.id });
    expect(await prisma.assetMaintenance.count({ where: { assetId: t.asset.id } })).toBe(1);
  });

  it("is not handed out while the repairer has it, and taking it from its holder leaves it in repair", async () => {
    const t = await ready();
    await t.give();
    await svc.sendForRepair(t.actor, t.asset.id, sent);
    expect(await t.takeBack()).toMatchObject({ ok: true });
    expect(await t.now()).toMatchObject({ status: "IN_REPAIR", assignedEmployeeId: null });
    expect((await t.repair()).backOn).toBeNull();
    expect(await t.give()).toMatchObject({ ok: false, message: svc.OUT_FOR_REPAIR });
    await svc.backFromRepair(t.actor, t.asset.id, { ...back, result: "NOT_FIXED", done: null });
    expect((await t.now()).status).toBe("AWAITING_CHECK");
    expect((await prisma.assetMaintenance.findFirstOrThrow({ where: { assetId: t.asset.id } })).title).toBe("Not fixed: Screen cracked");
  });

  it("ends an open repair when the asset leaves In repair another way", async () => {
    const t = await ready();
    await svc.sendForRepair(t.actor, t.asset.id, sent);
    await prisma.asset.update({ where: { id: t.asset.id }, data: { status: "RETIRED" } });
    expect(await t.repair()).toMatchObject({ result: "CLOSED", maintenanceId: null });
    expect((await t.repair()).backOn).not.toBeNull();
  });

  it("brings back something marked In repair that nobody recorded as sent, and offers what staff reported as the fault", async () => {
    const t = await ready();
    await prisma.asset.update({ where: { id: t.asset.id }, data: { status: "IN_REPAIR" } });
    await prisma.assetEssReport.create({ data: { organizationId: t.organizationId, assetId: t.asset.id, employeeId: t.employee.id, reportType: "DAMAGE", notes: "Keys are stuck" } });
    expect((await reads.getAssetRepair(t.organizationId, t.asset.id)).reported?.notes).toBe("Keys are stuck");
    expect(await svc.backFromRepair(t.actor, t.asset.id, { ...back, cost: null })).toMatchObject({ ok: true });
    expect((await t.now()).status).toBe("AVAILABLE");
    expect((await reads.getAssetRepair(t.organizationId, t.asset.id)).reported).toBeNull();
    // Another organisation cannot touch it.
    const other = await ready();
    expect(await svc.sendForRepair(other.actor, t.asset.id, sent)).toMatchObject({ ok: false });
  });
});
