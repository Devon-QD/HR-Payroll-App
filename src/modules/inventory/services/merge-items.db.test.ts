/**
 * Merging items against a THROW-AWAY migrated database (never staging or
 * production). Skipped unless HR_TEST_DATABASE_URL is set.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/src/modules/audit/services/record-audit-event", () => ({ recordAuditEvent: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("merge items (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./stock-engine");
  let merge: typeof import("./merge-items").mergeItems;
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./stock-engine");
    merge = (await import("./merge-items")).mergeItems;
  });

  it("moves stock and suppliers across, archives the duplicate, refuses a second merge", async () => {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Merge ${code}` } });
    const organizationId = org.id;
    const user = await prisma.user.create({ data: { organizationId, email: `m-${code}@example.test`, firstName: "Mo", lastName: "Merge" } });
    const l = await prisma.location.create({ data: { organizationId, code: `S-${code}`, name: "Store", locationType: "OFFICE" } });
    await prisma.inventoryLocationSetting.create({ data: { locationId: l.id, organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const ream = await prisma.inventoryUnit.create({ data: { organizationId, code: "RM", name: "Ream" } });
    const cat = await prisma.inventoryCategory.create({ data: { organizationId, name: "Toner" } });
    const keep = await prisma.inventoryItem.create({ data: { organizationId, sku: "T-1", name: "HP 58A", categoryId: cat.id, baseUnitId: each.id } });
    const dup = await prisma.inventoryItem.create({ data: { organizationId, sku: "T-2", name: "HP58A toner", categoryId: cat.id, baseUnitId: each.id } });
    const other = await prisma.inventoryItem.create({ data: { organizationId, sku: "P-1", name: "Paper", categoryId: cat.id, baseUnitId: ream.id } });
    const sup = await prisma.inventorySupplier.create({ data: { organizationId, name: `Office Co ${code}` } });
    await prisma.inventoryItemSupplier.create({ data: { itemId: dup.id, supplierId: sup.id, isPreferred: true } });
    const receive = (itemId: string, qty: number, cost: string) =>
      engine.postStock({ organizationId, actorUserId: user.id, type: "RECEIPT", lines: [{ itemId, enteredQuantity: qty * 1000, enteredUnitId: each.id, toLocationId: l.id, unitCost: cost }] });
    await receive(keep.id, 2, "100");
    await receive(dup.id, 3, "200");
    const actor = { organizationId, actorUserId: user.id };

    await expect(merge({ ...actor, duplicateId: dup.id, targetId: other.id })).rejects.toThrow(/counted the same way/);
    const done = await merge({ ...actor, duplicateId: dup.id, targetId: keep.id });
    expect(done.movementNumber).toMatch(/^ADJ-/);
    const bal = async (itemId: string) => Number((await prisma.inventoryBalance.findFirst({ where: { itemId, locationId: l.id } }))?.onHand ?? 0);
    expect(await bal(keep.id)).toBe(5);
    expect(await bal(dup.id)).toBe(0);
    const after = await prisma.inventoryItem.findUnique({ where: { id: dup.id } });
    expect(after).toMatchObject({ status: "ARCHIVED", mergedIntoId: keep.id });
    expect(await prisma.inventoryItemSupplier.findMany({ where: { itemId: keep.id }, select: { supplierId: true, isPreferred: true } })).toEqual([{ supplierId: sup.id, isPreferred: true }]);
    // (2 × 100 + 3 × 200) / 5 = 160 each.
    const { averageCosts } = await import("./costing");
    expect((await averageCosts(organizationId, [keep.id])).get(keep.id)).toBeCloseTo(160, 4);
    await expect(merge({ ...actor, duplicateId: dup.id, targetId: keep.id })).rejects.toThrow(/already merged/);
    expect(await engine.reconcileBalances(organizationId)).toEqual([]);
  });
});
