/**
 * The stock engine against a THROW-AWAY migrated database (never staging or
 * production). Skipped unless HR_TEST_DATABASE_URL is set; DATABASE_URL must
 * point at the same database.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/src/modules/audit/services/record-audit-event", () => ({ recordAuditEvent: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("stock engine (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./stock-engine");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./stock-engine");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Stock ${code}` } });
    const organizationId = org.id;
    const user = await prisma.user.create({ data: { organizationId, email: `s-${code}@example.test`, firstName: "Sam", lastName: "Store" } });
    const loc = async (name: string, holdsStock = true) => {
      const l = await prisma.location.create({ data: { organizationId, code: `${name}-${code}`, name, locationType: "OFFICE" } });
      await prisma.inventoryLocationSetting.create({ data: { locationId: l.id, organizationId, holdsStock } });
      return l.id;
    };
    const main = await loc("Main store");
    const ict = await loc("ICT cupboard");
    const office = await loc("Office", false);
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const box = await prisma.inventoryUnit.create({ data: { organizationId, code: "BOX", name: "Box" } });
    const cat = await prisma.inventoryCategory.create({ data: { organizationId, name: "Printer supplies" } });
    const item = await prisma.inventoryItem.create({ data: { organizationId, sku: "TN-1", name: "HP 58A toner", categoryId: cat.id, baseUnitId: each.id } });
    await prisma.inventoryItemUnit.create({ data: { itemId: item.id, unitId: box.id, factor: "12" } });
    const base = { organizationId, actorUserId: user.id };
    const line = (qty: number, more: Partial<import("./stock-engine").StockLineInput> = {}) => ({ itemId: item.id, enteredQuantity: qty * 1000, enteredUnitId: each.id, ...more });
    const balance = async (locationId: string) => {
      const b = await prisma.inventoryBalance.findFirst({ where: { itemId: item.id, locationId } });
      return { onHand: Number(b?.onHand ?? 0), reserved: Number(b?.reserved ?? 0) };
    };
    return { organizationId, main, ict, office, each, box, item, base, line, balance };
  }

  it("receives in boxes, issues, transfers and numbers each document", async () => {
    const t = await setup();
    const rcv = await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(2, { enteredUnitId: t.box.id, toLocationId: t.main, unitCost: "685.00" })] });
    expect(rcv.number).toMatch(/^GRN-\d{4}-00001$/);
    expect(await t.balance(t.main)).toEqual({ onHand: 24, reserved: 0 });
    await engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(3, { fromLocationId: t.main })], recipient: { type: "OTHER", text: "Front desk" } });
    await engine.postStock({ ...t.base, type: "TRANSFER", lines: [t.line(5, { fromLocationId: t.main, toLocationId: t.ict })] });
    expect(await t.balance(t.main)).toEqual({ onHand: 16, reserved: 0 });
    expect(await t.balance(t.ict)).toEqual({ onHand: 5, reserved: 0 });
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("refuses negative stock, locations that hold no stock and the wrong unit", async () => {
    const t = await setup();
    await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(2, { toLocationId: t.main })] });
    await expect(engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(3, { fromLocationId: t.main })] })).rejects.toThrow(/2 available, 3 needed/);
    await expect(engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(1, { toLocationId: t.office })] })).rejects.toThrow(/doesn't hold stock/);
    await expect(engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(0.5, { toLocationId: t.main })] })).rejects.toThrow(/whole units/);
    expect(await t.balance(t.main)).toEqual({ onHand: 2, reserved: 0 });
  });

  it("posting the same form twice records it once", async () => {
    const t = await setup();
    const key = randomUUID();
    const input = { ...t.base, type: "RECEIPT" as const, idempotencyKey: key, lines: [t.line(4, { toLocationId: t.main })] };
    const [a, b] = await Promise.all([engine.postStock(input), engine.postStock(input)]);
    expect(a.transactionId).toBe(b.transactionId);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(await t.balance(t.main)).toEqual({ onHand: 4, reserved: 0 });
  });

  it("two people issuing the last units at once: one wins, stock never goes below zero", async () => {
    const t = await setup();
    await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(5, { toLocationId: t.main })] });
    const tries = await Promise.allSettled(
      Array.from({ length: 8 }, () => engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(2, { fromLocationId: t.main })] })),
    );
    expect(tries.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await t.balance(t.main)).toEqual({ onHand: 1, reserved: 0 });
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("reservations hold stock back, and an issue can use its own", async () => {
    const t = await setup();
    await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(5, { toLocationId: t.main })] });
    await engine.postStock({ ...t.base, type: "RESERVE", lines: [t.line(3, { fromLocationId: t.main })] });
    await expect(engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(3, { fromLocationId: t.main })] })).rejects.toThrow(/2 available/);
    await engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(3, { fromLocationId: t.main, fromReserved: 3000 })] });
    expect(await t.balance(t.main)).toEqual({ onHand: 2, reserved: 0 });
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("reverses once, refuses when the stock has moved on, and keeps the original", async () => {
    const t = await setup();
    const rcv = await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(4, { toLocationId: t.main })] });
    const iss = await engine.postStock({ ...t.base, type: "ISSUE", lines: [t.line(3, { fromLocationId: t.main })] });
    await expect(engine.reverseStock({ ...t.base, transactionId: rcv.transactionId, reason: "Wrong delivery" })).rejects.toThrow(/Not enough stock/);
    const rev = await engine.reverseStock({ ...t.base, transactionId: iss.transactionId, reason: "Issued by mistake" });
    expect(rev.number).toMatch(/^REV-/);
    await expect(engine.reverseStock({ ...t.base, transactionId: iss.transactionId, reason: "Again" })).rejects.toThrow(/already reversed/);
    expect(await t.balance(t.main)).toEqual({ onHand: 4, reserved: 0 });
    expect(await prisma.inventoryTransaction.count({ where: { organizationId: t.organizationId } })).toBe(3);
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("the database itself refuses a negative balance written around the engine", async () => {
    const t = await setup();
    await engine.postStock({ ...t.base, type: "RECEIPT", lines: [t.line(1, { toLocationId: t.main })] });
    await expect(prisma.inventoryBalance.updateMany({ where: { itemId: t.item.id }, data: { onHand: "-1" } })).rejects.toThrow();
  });
});
