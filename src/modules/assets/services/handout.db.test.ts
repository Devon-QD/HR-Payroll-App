/** The counter against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/governance/services/outbox", () => ({ deliverSoon: async () => undefined }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("the counter (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("@/src/modules/inventory/services/stock-engine");
  let rq: typeof import("@/src/modules/inventory/services/requests");
  let counter: typeof import("./handout");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("@/src/modules/inventory/services/stock-engine");
    rq = await import("@/src/modules/inventory/services/requests");
    counter = await import("./handout");
  });

  async function ready() {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Counter ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `c-${code}@example.test`, firstName: "Cou", lastName: "Nter" } });
    const asker = await prisma.user.create({ data: { organizationId, email: `k-${code}@example.test`, firstName: "As", lastName: "Ker" } });
    const employee = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Taker", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") } });
    const store = await prisma.location.create({ data: { organizationId, code: `S-${code}`, name: "Store", locationType: "OFFICE" } });
    await prisma.inventoryLocationSetting.create({ data: { locationId: store.id, organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const category = await prisma.inventoryCategory.create({ data: { organizationId, name: "Accessories" } });
    const mouse = await prisma.inventoryItem.create({ data: { organizationId, sku: "M-1", name: "Mouse", categoryId: category.id, baseUnitId: each.id } });
    await engine.postStock({ organizationId, actorUserId: user.id, type: "RECEIPT", lines: [{ itemId: mouse.id, enteredQuantity: 5000, enteredUnitId: each.id, toLocationId: store.id }] });
    const asset = (n: number, data: object = {}) =>
      prisma.asset.create({ data: { organizationId, assetNumber: `C${n}-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", locationId: store.id, ...data } as never });
    // Everything in this organisation: what the counter does with access is the asset rules' own test.
    const assets = { can: () => true, canOn: () => true, canMove: () => true, canEverywhere: () => true, where: () => ({}) } as never;
    const by = { organizationId, userId: user.id, audit: { ipAddress: null, userAgent: null, clientHostName: null }, assets };
    const issue = (quantity: number) => (tx: Parameters<typeof engine.postStockInTx>[0]) =>
      engine.postStockInTx(tx, {
        organizationId, actorUserId: user.id, type: "ISSUE", recipient: { type: "EMPLOYEE", employeeId: employee.id },
        lines: [{ itemId: mouse.id, enteredQuantity: quantity * 1000, enteredUnitId: each.id, fromLocationId: store.id }],
      });
    const onHand = async () => Number((await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: mouse.id } })).onHand);
    const give = (over: object) => counter.giveOut(by, { formKey: randomUUID(), assetIds: [], employeeId: employee.id, at: new Date(), dueBack: null, notes: null, stock: null, requestId: null, ...over });
    return { organizationId, user, asker, employee, mouse, asset, by, issue, onHand, give };
  }

  it("gives out a laptop and a mouse together, and one undo reverses both", async () => {
    const t = await ready();
    const laptop = await t.asset(1);
    const done = await t.give({ assetIds: [laptop.id], stock: t.issue(1) });
    expect(done.assetNumbers).toEqual([laptop.assetNumber]);
    expect(await prisma.asset.findUniqueOrThrow({ where: { id: laptop.id } })).toMatchObject({ status: "ASSIGNED", assignedEmployeeId: t.employee.id });
    expect(await t.onHand()).toBe(4);
    expect(await prisma.inventoryTransaction.count({ where: { handoutId: done.handoutId } })).toBe(1);

    await counter.undoHandout(t.by, done.handoutId);
    expect(await prisma.asset.findUniqueOrThrow({ where: { id: laptop.id } })).toMatchObject({ status: "AVAILABLE", assignedEmployeeId: null });
    expect(await prisma.assetAssignment.count({ where: { assetId: laptop.id, returnedAt: null } })).toBe(0);
    expect(await t.onHand()).toBe(5);
    await expect(counter.undoHandout(t.by, done.handoutId)).rejects.toThrow("already undone");
    // It can go straight out again.
    await t.give({ assetIds: [laptop.id] });
  });

  it("saves nothing when one part is refused", async () => {
    const t = await ready();
    const laptop = await t.asset(1);
    await expect(t.give({ assetIds: [laptop.id], stock: t.issue(9) })).rejects.toThrow();
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: laptop.id } })).status).toBe("AVAILABLE");
    const inRepair = await t.asset(2, { status: "IN_REPAIR" });
    await expect(t.give({ assetIds: [laptop.id, inRepair.id], stock: t.issue(1) })).rejects.toThrow("not available");
    expect(await t.onHand()).toBe(5);
    expect(await prisma.assetHandout.count({ where: { organizationId: t.organizationId } })).toBe(0);
  });

  it("gives a ticket out once, even when it is sent twice at the same moment", async () => {
    const t = await ready();
    const laptop = await t.asset(1);
    const formKey = randomUUID();
    const sent = await Promise.allSettled([1, 2].map(() => t.give({ formKey, assetIds: [laptop.id], stock: t.issue(1) })));
    expect(sent.map((s) => s.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await t.onHand()).toBe(4);
    expect(await prisma.assetAssignment.count({ where: { assetId: laptop.id } })).toBe(1);
  });

  it("undoes nothing when the laptop has moved on, and puts back who it was kept for", async () => {
    const t = await ready();
    const [moved, kept] = [await t.asset(1), await t.asset(2, { setAsideForEmployeeId: t.employee.id, setAsideAt: new Date() })];
    const first = await t.give({ assetIds: [moved.id], stock: t.issue(1) });
    await counter.takeBack(t.by, { assets: [{ id: moved.id, status: "AWAITING_CHECK" }], at: new Date(), notes: null, stock: null });
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: moved.id } })).status).toBe("AWAITING_CHECK");
    await expect(counter.undoHandout(t.by, first.handoutId)).rejects.toThrow("Nothing was undone");
    expect(await t.onHand()).toBe(4);

    const second = await t.give({ assetIds: [kept.id] });
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: kept.id } })).setAsideForEmployeeId).toBeNull();
    await counter.undoHandout(t.by, second.handoutId);
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: kept.id } })).setAsideForEmployeeId).toBe(t.employee.id);
  });

  it("keeps both notes, both names and the chosen place when it comes back", async () => {
    const t = await ready();
    const [laptop, office] = [await t.asset(1), await prisma.location.create({ data: { organizationId: t.organizationId, code: `O-${randomUUID().slice(0, 6)}`, name: "ICT office", locationType: "OFFICE" } })];
    const mouse = await t.asset(2, { parentAssetId: laptop.id });
    await t.give({ assetIds: [laptop.id], notes: "With charger" });
    // Reported for repair while they have it: it can still come back.
    await prisma.asset.update({ where: { id: laptop.id }, data: { status: "IN_REPAIR" } });
    const back = (toLocationId: string | null) => counter.takeBack(t.by, { assets: [{ id: laptop.id, status: "AVAILABLE" }], at: new Date(), notes: "Charger missing", toLocationId, stock: null });
    await expect(back("nowhere")).rejects.toThrow("couldn't find the place");
    expect(await prisma.assetAssignment.count({ where: { assetId: laptop.id, returnedAt: null } })).toBe(1);

    await back(office.id);
    expect(await prisma.assetAssignment.findFirstOrThrow({ where: { assetId: laptop.id } })).toMatchObject({ notes: "With charger", returnNotes: "Charger missing", assignedByUserId: t.user.id, returnedByUserId: t.user.id });
    expect(await prisma.asset.findMany({ where: { id: { in: [laptop.id, mouse.id] } }, select: { locationId: true, status: true } })).toEqual([{ locationId: office.id, status: "AVAILABLE" }, { locationId: office.id, status: "AVAILABLE" }]);
    const moves = await prisma.assetPlaceChange.findMany({ where: { assetId: laptop.id, toLocationId: office.id } });
    expect(moves).toMatchObject([{ source: "CUSTODY" }]);
    await expect(back(null)).rejects.toThrow("nothing to take back");
  });

  it("gives out a staff request, reopens it on undo, and gives it out again", async () => {
    const t = await ready();
    const asked = await rq.createRequest({ organizationId: t.organizationId, userId: t.asker.id }, { employeeId: t.employee.id, lines: [{ itemId: t.mouse.id, quantity: 2000 }] });
    if (!asked.ok) throw new Error(asked.message);
    await rq.decideRequest({ organizationId: t.organizationId, userId: t.user.id }, { requestId: asked.requestId, approve: true });
    const status = async () => (await prisma.inventoryRequest.findUniqueOrThrow({ where: { id: asked.requestId } })).status;

    const done = await t.give({ requestId: asked.requestId });
    expect([await status(), await t.onHand()]).toEqual(["ISSUED", 3]);
    await counter.undoHandout(t.by, done.handoutId);
    expect([await status(), await t.onHand()]).toEqual(["APPROVED", 5]);
    await t.give({ requestId: asked.requestId });
    expect([await status(), await t.onHand()]).toEqual(["ISSUED", 3]);
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });
});
