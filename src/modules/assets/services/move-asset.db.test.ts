/** Moving an asset, against a THROW-AWAY migrated database. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("moving an asset (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let moves: typeof import("./move-asset");
  let assign: typeof import("./assign-asset");
  let repairs: typeof import("./repairs");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    moves = await import("./move-asset");
    assign = await import("./assign-asset");
    repairs = await import("./repairs");
  });

  it("changes the place and not who has it, takes paired items along, and keeps every rule", async () => {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Move ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `m-${code}@example.test`, firstName: "Mo", lastName: "Ver" } });
    const ana = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Taker", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") } });
    const [store, office, closed] = await Promise.all((["ACTIVE", "ACTIVE", "INACTIVE"] as const).map((status, i) => prisma.location.create({ data: { organizationId, code: `${i}-${code}`, name: ["Store", "Office", "Closed"][i], locationType: "OFFICE", status } as never })));
    const make = (n: string, parentAssetId: string | null = null) => prisma.asset.create({ data: { organizationId, assetNumber: `${n}-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", locationId: store.id, parentAssetId, condition: "FAIR" } as never });
    const laptop = await make("L");
    const dock = await make("D", laptop.id);
    const access = { can: () => true, canOn: () => true, canMove: () => true, canEverywhere: () => true, where: () => ({}) } as never;
    const audit = { ipAddress: null, userAgent: null, clientHostName: null };
    const on = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    const move = (assetId: string, locationId: string, as = access) => moves.moveAsset({ organizationId, actorUserId: user.id, access: as, assetId, locationId, on, audit });
    const at = async (id: string) => prisma.asset.findUniqueOrThrow({ where: { id }, select: { locationId: true, assignedEmployeeId: true, status: true, condition: true } });
    const give = (to: { employeeId: string } | { locationId: string }) => assign.assignAssetCustody({ organizationId, access, actorUserId: user.id, assetId: laptop.id, assigneeKind: "employeeId" in to ? "employee" : "location", employeeId: null, locationId: null, ...to, notes: null, assignedAt: on, originalAssignedOn: null, originalAssignedPrecision: null, expectedReturnAt: null, previousReturnedAt: null, assignmentType: "ISSUE", audit });

    expect((await move(laptop.id, office.id)).ok).toBe(true);
    expect((await at(laptop.id)).locationId).toBe(office.id);
    expect((await at(dock.id)).locationId).toBe(office.id);
    expect(await prisma.assetPlaceChange.findFirst({ where: { assetId: laptop.id }, orderBy: { changedAt: "desc" } })).toMatchObject({ fromLocationId: store.id, toLocationId: office.id, changedByUserId: user.id });

    // Refused: already there, closed place, a paired item alone, a place outside their access.
    expect((await move(laptop.id, office.id)).message).toContain("already at");
    expect((await move(laptop.id, closed.id)).ok).toBe(false);
    expect((await move(dock.id, store.id)).message).toContain("paired");
    expect((await move(laptop.id, store.id, { can: () => true, canOn: () => true, canMove: () => false, where: () => ({}) } as never)).message).toContain("does not cover");
    expect((await at(laptop.id)).locationId).toBe(office.id);

    // A person keeps it.
    expect((await give({ employeeId: ana.id })).ok).toBe(true);
    expect((await move(laptop.id, store.id)).ok).toBe(true);
    expect(await at(laptop.id)).toMatchObject({ locationId: store.id, assignedEmployeeId: ana.id, status: "ASSIGNED" });
    expect(await prisma.assetAssignment.count({ where: { assetId: laptop.id } })).toBe(1);

    // An office passes it to the next office, on record, in the condition it is in.
    expect((await give({ locationId: store.id })).ok).toBe(true);
    expect((await move(laptop.id, office.id)).ok).toBe(true);
    expect(await prisma.assetAssignment.findMany({ where: { assetId: laptop.id, returnedAt: null }, select: { locationId: true } })).toEqual([{ locationId: office.id }]);
    expect(await at(laptop.id)).toMatchObject({ locationId: office.id, status: "ASSIGNED", condition: "FAIR" });

    await repairs.sendForRepair({ organizationId, userId: user.id }, laptop.id, { fault: "Screen", supplierName: null, reference: null, sentOn: on.toISOString().slice(0, 10), dueBackOn: null });
    expect((await move(laptop.id, store.id)).ok).toBe(false);
  });
});
