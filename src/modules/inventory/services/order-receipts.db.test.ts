/** Orders against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

const SAME_FORM = "11111111-1111-4111-8111-111111111111";

describe.skipIf(!url)("on order and receiving (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("@/src/modules/inventory/services/stock-engine");
  let receipts: typeof import("./order-receipts");
  let data: typeof import("@/src/modules/inventory/data/get-on-order");
  let stock: typeof import("@/src/modules/inventory/data/get-inventory");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("@/src/modules/inventory/services/stock-engine");
    receipts = await import("./order-receipts");
    data = await import("@/src/modules/inventory/data/get-on-order");
    stock = await import("@/src/modules/inventory/data/get-inventory");
  });

  async function setUp() {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Order ${code}` } })).id;
    const userId = (await prisma.user.create({ data: { organizationId, email: `o-${code}@example.test`, firstName: "Or", lastName: "Der" } })).id;
    const store = await prisma.location.create({ data: { organizationId, code: `S-${code}`, name: "Store", locationType: "OFFICE" } });
    await prisma.inventoryLocationSetting.create({ data: { locationId: store.id, organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const category = await prisma.inventoryCategory.create({ data: { organizationId, name: "Toner" } });
    const item = await prisma.inventoryItem.create({ data: { organizationId, sku: "T-1", name: "Toner", categoryId: category.id, baseUnitId: each.id } });
    await prisma.inventoryReorderPolicy.create({ data: { organizationId, itemId: item.id, reorderAt: 2, maxLevel: 10 } });
    const sequence = await prisma.numberingSequence.findFirst({ where: { organizationId }, select: { id: true } });
    const type = await prisma.registryReferenceType.create({ data: { organizationId, code: `RQ-${code}`, name: "Requisition", recordKind: "REQUISITION", ...(sequence ? { sequenceId: sequence.id } : {}) } as never });
    const record = await prisma.registryRecord.create({ data: { organizationId, referenceTypeId: type.id, referenceNumber: `RQ/${code}`, subject: "Toner", issuanceStatus: "ISSUED", createdByUserId: userId } as never });
    await prisma.registryRequisition.create({ data: { recordId: record.id, organizationId, status: "SUBMITTED", requesterUserId: userId, supplier: "Paper Co" } });
    const line = (lineNo: number, over: object) => prisma.registryRequisitionLine.create({ data: { recordId: record.id, lineNo, description: "Line", quantity: 10, unitPrice: 5, amount: 50, ...over } });
    const toner = await line(1, { description: "Toner", inventoryItemId: item.id });
    const laptops = await line(2, { description: "Laptop", quantity: 2, isEquipment: true });
    const approve = () => prisma.registryRequisition.update({ where: { recordId: record.id }, data: { status: "APPROVED" } });
    const receive = async (quantity: number, seen: string | null, key = randomUUID()) =>
      prisma.$transaction((tx) =>
        receipts.recordSuppliesArrival(tx, {
          organizationId, userId, recordId: record.id, seen,
          post: () => engine.postStockInTx(tx, { organizationId, actorUserId: userId, type: "RECEIPT", idempotencyKey: key, lines: [{ itemId: item.id, enteredQuantity: quantity * 1000, enteredUnitId: each.id, toLocationId: store.id }] } as never),
        }),
      );
    const mark = async () => receipts.arrivedMark(await receipts.orderArrivals(record.id));
    const row = async () => (await stock.getRegister(organizationId)).rows[0]!;
    return { organizationId, userId, item, record, toner, laptops, approve, receive, mark, row };
  }

  it("counts what is coming, takes a part delivery, and puts it back when the receipt is reversed", async () => {
    const o = await setUp();
    // Waiting for approval already counts, so nobody orders it twice.
    expect(await o.row()).toMatchObject({ stock: "out", onTheWay: true, suggested: null, onOrder: { approved: 0, waiting: 10 } });
    await expect(o.receive(4, null)).rejects.toThrow(/no longer be received/);
    await o.approve();
    const before = await o.mark();
    const first = await o.receive(4, before, SAME_FORM);
    expect((await o.row()).onOrder).toMatchObject({ approved: 6, waiting: 0 });
    expect(await o.row()).toMatchObject({ available: 4, stock: "ok" });

    // The same form twice is one delivery; an old form is refused and posts nothing.
    expect((await o.receive(4, before, SAME_FORM)).transactionId).toBe(first.transactionId);
    await expect(o.receive(6, before)).rejects.toThrow(/Someone else/);
    expect((await o.row()).available).toBe(4);

    await engine.reverseStock({ organizationId: o.organizationId, actorUserId: o.userId, transactionId: first.transactionId, reason: "Wrong box" } as never);
    expect((await o.row()).onOrder).toMatchObject({ approved: 10 });
    // More than ordered is kept as it came, and nothing is left to come.
    await o.receive(12, await o.mark());
    expect((await o.row()).onOrder).toBeNull();
  });

  it("closes the rest, and tracks equipment by its entry", async () => {
    const o = await setUp();
    await o.approve();
    const draft = await prisma.recordDraft.create({ data: { organizationId: o.organizationId, kind: "ASSET", title: "Laptop", payload: {}, createdByUserId: o.userId } });
    const enter = (quantity: number) => prisma.$transaction((tx) => receipts.recordEquipmentArrival(tx, { organizationId: o.organizationId, userId: o.userId, lineId: o.laptops.id, draftId: draft.id, quantity }));
    const list = () => data.listOpenOrders(o.organizationId, { within: null, equipment: true });
    const laptop = async () => (await list())[0]!.lines.find((l) => l.isEquipment);
    await enter(2);
    await enter(1); // sent again with one serial fewer
    expect(await laptop()).toMatchObject({ ordered: 2, arrived: 1, toCheck: 1 });
    await prisma.recordDraft.update({ where: { id: draft.id }, data: { status: "DISCARDED" } });
    expect(await laptop()).toMatchObject({ arrived: 0 });

    const close = (lineId: string, closed: boolean) => prisma.$transaction((tx) => receipts.setLineClosed(tx, { organizationId: o.organizationId, userId: o.userId, lineId, recordId: o.record.id, closed }));
    await close(o.toner.id, true);
    expect((await o.row()).onOrder).toBeNull();
    expect(await list()).toHaveLength(1);
    await close(o.laptops.id, true);
    expect(await list()).toHaveLength(0);
    await close(o.toner.id, false);
    expect((await o.row()).onOrder).toMatchObject({ approved: 10 });
    // Someone who looks after other stock, and no equipment, sees no order.
    expect(await data.listOpenOrders(o.organizationId, { within: ["other"], equipment: false })).toHaveLength(0);
  });
});
