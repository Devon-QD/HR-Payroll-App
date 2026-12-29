/** One history, against a THROW-AWAY migrated database. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/governance/services/outbox", () => ({ deliverSoon: async () => undefined }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("one history (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("@/src/modules/inventory/services/stock-engine");
  let counter: typeof import("@/src/modules/assets/services/handout");
  let repairs: typeof import("@/src/modules/assets/services/repairs");
  let reads: typeof import("./get-resource-history");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("@/src/modules/inventory/services/stock-engine");
    counter = await import("@/src/modules/assets/services/handout");
    repairs = await import("@/src/modules/assets/services/repairs");
    reads = await import("./get-resource-history");
  });

  it("tells the same story from the asset, the person and the room, and keeps to what the viewer may see", async () => {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `History ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `h-${code}@example.test`, firstName: "Cou", lastName: "Nter" } });
    const ana = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Taker", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") } });
    const [store, office] = await Promise.all(["Store", "ICT office"].map((name, i) => prisma.location.create({ data: { organizationId, code: `${i}-${code}`, name, locationType: "OFFICE" } })));
    await prisma.inventoryLocationSetting.create({ data: { locationId: store.id, organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const category = await prisma.inventoryCategory.create({ data: { organizationId, name: "Accessories" } });
    const mouse = await prisma.inventoryItem.create({ data: { organizationId, sku: "M-1", name: "Mouse", categoryId: category.id, baseUnitId: each.id } });
    await engine.postStock({ organizationId, actorUserId: user.id, type: "RECEIPT", lines: [{ itemId: mouse.id, enteredQuantity: 5000, enteredUnitId: each.id, toLocationId: store.id }] });
    const laptop = await prisma.asset.create({ data: { organizationId, assetNumber: `L-${code}`, assetType: "LAPTOP", category: "COMPUTER_EQUIPMENT", locationId: store.id } as never });
    const assets = { can: () => true, canOn: () => true, canMove: () => true, canEverywhere: () => true, where: () => ({}) } as never;
    const by = { organizationId, userId: user.id, audit: { ipAddress: null, userAgent: null, clientHostName: null }, assets };
    await counter.giveOut(by, {
      formKey: randomUUID(), assetIds: [laptop.id], employeeId: ana.id, at: new Date(), dueBack: null, notes: "With charger", requestId: null,
      stock: (tx) => engine.postStockInTx(tx, { organizationId, actorUserId: user.id, type: "ISSUE", recipient: { type: "EMPLOYEE", employeeId: ana.id }, lines: [{ itemId: mouse.id, enteredQuantity: 1000, enteredUnitId: each.id, fromLocationId: store.id }] }),
    });
    const today = new Date().toISOString().slice(0, 10);
    await repairs.sendForRepair({ organizationId, userId: user.id }, laptop.id, { fault: "Cracked", supplierName: "Massy", reference: null, sentOn: today, dueBackOn: null });
    await repairs.backFromRepair({ organizationId, userId: user.id }, laptop.id, { result: "FIXED", backOn: today, done: "New screen", cost: 850, condition: null });
    await counter.takeBack(by, { assets: [{ id: laptop.id, status: "AVAILABLE" }], at: new Date(), notes: "Charger missing", toLocationId: office.id, stock: null });

    const all = { assets: {}, stock: null };
    const of = async (target: Parameters<typeof reads.getResourceHistory>[1], limit: Parameters<typeof reads.getResourceHistory>[2] = all) => (await reads.getResourceHistory(organizationId, target, limit)).events;

    const asset = await of({ assetId: laptop.id }, { ...all, showsCost: true });
    const titles = asset.map((e) => e.title);
    for (const title of ["Given to Ana Taker", "Sent for repair to Massy", "Back from repair: fixed", "Taken back from Ana Taker", "Moved from Store to ICT office", "Added to the register"]) expect(titles).toContain(title);
    // The work is told once, by the repair.
    expect(asset.filter((e) => e.group === "repairs")).toHaveLength(2);
    expect(asset.find((e) => e.title.startsWith("Given"))).toMatchObject({ detail: "With charger", by: "Cou Nter" });
    expect(asset.find((e) => e.title.startsWith("Taken back"))).toMatchObject({ detail: "Charger missing", by: "Cou Nter" });
    expect(titles.indexOf("Taken back from Ana Taker")).toBeLessThan(titles.indexOf("Given to Ana Taker"));
    expect(asset.find((e) => e.title.startsWith("Back from"))?.detail).toContain("850");
    expect((await of({ assetId: laptop.id })).find((e) => e.title.startsWith("Back from"))?.detail).toBe("New screen");

    const person = await of({ employeeId: ana.id });
    expect(person.map((e) => e.title).sort()).toEqual(["Given out", "Supplies given out", "Taken back"]);
    expect(person.find((e) => e.group === "supplies")?.detail).toBe("1 each Mouse");
    // No stock access, or none of these assets: neither is told.
    expect((await of({ employeeId: ana.id }, { assets: {}, stock: undefined })).some((e) => e.group === "supplies")).toBe(false);
    expect((await of({ employeeId: ana.id }, { assets: {}, stock: [] })).some((e) => e.group === "supplies")).toBe(false);
    expect(await of({ employeeId: ana.id }, { assets: { id: "none" }, stock: undefined })).toEqual([]);

    expect((await of({ locationIds: [office.id] })).map((e) => e.title)).toEqual(["Came in from Store"]);
    expect((await of({ locationIds: [store.id] })).map((e) => e.title).sort()).toEqual(["Came in", "Left for ICT office", "Supplies given out to Ana Taker", "Supplies received"]);
    // All of it between two days names each asset, and leaves out what was before or after.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const everything = await of({ from: yesterday, to: today });
    expect(everything.find((e) => e.title === "Given to Ana Taker")).toMatchObject({ asset: { id: laptop.id, number: laptop.assetNumber }, href: `/assets/${laptop.id}` });
    expect(everything.find((e) => e.title === "Sent for repair to Massy")?.asset?.id).toBe(laptop.id);
    for (const title of ["Supplies received", "Supplies given out to Ana Taker", "Moved from Store to ICT office", "Added to the register"]) expect(everything.map((e) => e.title)).toContain(title);
    expect(everything.every((e) => !e.detail?.includes("850"))).toBe(true);
    expect(await of({ from: "2020-01-01", to: "2020-12-31" })).toEqual([]);
    expect(await of({ from: yesterday, to: today }, { assets: { id: "none" }, stock: undefined })).toEqual([]);
    expect(await reads.listSuppliesKept(organizationId, [store.id], null)).toMatchObject([{ name: "Mouse", quantity: "4 each" }]);
    expect(await reads.listSuppliesKept(organizationId, [store.id], [])).toEqual([]);
  });
});
