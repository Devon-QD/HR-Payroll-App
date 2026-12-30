/**
 * Stocktakes against a THROW-AWAY migrated database (never staging or
 * production). Skipped unless HR_TEST_DATABASE_URL is set; DATABASE_URL must
 * point at the same database.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/src/modules/audit/services/record-audit-event", () => ({ recordAuditEvent: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("stocktakes (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./stock-engine");
  let st: typeof import("./stocktakes");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./stock-engine");
    st = await import("./stocktakes");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Count ${code}` } });
    const organizationId = org.id;
    const user = await prisma.user.create({ data: { organizationId, email: `c-${code}@example.test`, firstName: "Cam", lastName: "Count" } });
    const loc = async (name: string) => {
      const l = await prisma.location.create({ data: { organizationId, code: `${name}-${code}`, name, locationType: "OFFICE" } });
      await prisma.inventoryLocationSetting.create({ data: { locationId: l.id, organizationId, holdsStock: true } });
      return l.id;
    };
    const main = await loc("Main store");
    const ict = await loc("ICT cupboard");
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const cat = await prisma.inventoryCategory.create({ data: { organizationId, name: "Paper" } });
    const mk = (sku: string, name: string) => prisma.inventoryItem.create({ data: { organizationId, sku, name, categoryId: cat.id, baseUnitId: each.id } });
    const paper = await mk("P-1", "A4 paper");
    const pens = await mk("P-2", "Blue pens");
    const actor = { organizationId, userId: user.id };
    const receive = (itemId: string, qty: number, locationId = main) =>
      engine.postStock({ organizationId, actorUserId: user.id, type: "RECEIPT", lines: [{ itemId, enteredQuantity: qty * 1000, enteredUnitId: each.id, toLocationId: locationId, unitCost: "10" }] });
    const onHand = async (itemId: string, locationId = main) => Number((await prisma.inventoryBalance.findFirst({ where: { itemId, locationId } }))?.onHand ?? 0);
    const lines = (id: string) => prisma.inventoryStocktakeLine.findMany({ where: { stocktakeId: id }, orderBy: { createdAt: "asc" } });
    return { organizationId, main, ict, each, paper, pens, actor, receive, onHand, lines, userId: user.id };
  }

  it("counts, explains the differences and sets stock to the count in one movement", async () => {
    const t = await setup();
    await t.receive(t.paper.id, 10);
    await t.receive(t.pens.id, 5);
    const started = await st.startStocktake(t.actor, { title: "Year end", locationIds: [t.main], categoryIds: [], blind: false, notes: null });
    expect(started.number).toMatch(/^CNT-\d{4}-00001$/);
    expect(started.lines).toBe(2);
    const [a, b] = await t.lines(started.id);
    const paperLine = a.itemId === t.paper.id ? a : b;
    const pensLine = a.itemId === t.paper.id ? b : a;

    await st.saveCounts(t.actor, started.id, [{ lineId: paperLine.id, counted: 8000, reason: null, note: null }]);
    await expect(st.submitStocktake(t.actor, started.id)).rejects.toThrow(/not counted yet.*needs a reason/);
    await st.saveCounts(t.actor, started.id, [
      { lineId: paperLine.id, counted: 8000, reason: "LOST", note: null },
      { lineId: pensLine.id, counted: 6000, reason: "UNRECORDED_RECEIPT", note: null },
    ]);
    await st.submitStocktake(t.actor, started.id);
    await expect(st.saveCounts(t.actor, started.id, [{ lineId: paperLine.id, counted: 1000, reason: "LOST", note: null }])).rejects.toThrow(/waiting for approval/);

    const approved = await st.approveStocktake(t.actor, started.id, null);
    expect(approved.number).toMatch(/^STK-\d{4}-00001$/);
    expect(await t.onHand(t.paper.id)).toBe(8);
    expect(await t.onHand(t.pens.id)).toBe(6);
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
    await expect(st.approveStocktake(t.actor, started.id, null)).rejects.toThrow(/already approved/);
  });

  it("won't approve when stock moved during the count, until those lines are counted again", async () => {
    const t = await setup();
    await t.receive(t.paper.id, 10);
    const started = await st.startStocktake(t.actor, { title: "Shelf A", locationIds: [t.main], categoryIds: [], blind: true, notes: null });
    const [line] = await t.lines(started.id);
    await st.saveCounts(t.actor, started.id, [{ lineId: line.id, counted: 10000, reason: null, note: null }]);
    await st.submitStocktake(t.actor, started.id);
    await engine.postStock({ organizationId: t.organizationId, actorUserId: t.userId, type: "ISSUE", recipient: { type: "OTHER", text: "Desk" }, lines: [{ itemId: t.paper.id, enteredQuantity: 2000, enteredUnitId: t.each.id, fromLocationId: t.main }] });
    await expect(st.approveStocktake(t.actor, started.id, null)).rejects.toThrow(/Stock moved during the count for 1 line \(A4 paper\)/);

    expect(await st.refreshStaleLines(t.actor, started.id)).toBe(1);
    const [fresh] = await t.lines(started.id);
    expect(Number(fresh.expected)).toBe(8);
    expect(fresh.counted).toBeNull();
    await st.saveCounts(t.actor, started.id, [{ lineId: fresh.id, counted: 8000, reason: null, note: null }]);
    await st.submitStocktake(t.actor, started.id);
    const done = await st.approveStocktake(t.actor, started.id, "All matched");
    expect(done.transactionId).toBeNull();
    expect(await t.onHand(t.paper.id)).toBe(8);
  });

  it("adds what was found, allows one open count per place, and cancels", async () => {
    const t = await setup();
    await t.receive(t.paper.id, 3);
    const first = await st.startStocktake(t.actor, { title: "Main", locationIds: [t.main], categoryIds: [], blind: false, notes: null });
    await expect(st.startStocktake(t.actor, { title: "All", locationIds: [], categoryIds: [], blind: false, notes: null })).rejects.toThrow(/still open/);
    const other = await st.startStocktake(t.actor, { title: "ICT", locationIds: [t.ict], categoryIds: [], blind: false, notes: null });
    expect(other.lines).toBe(0);
    await st.addCountLine(t.actor, other.id, { itemId: t.pens.id, locationId: t.ict, batchId: null, counted: 4000 });
    await expect(st.addCountLine(t.actor, other.id, { itemId: t.pens.id, locationId: t.ict, batchId: null, counted: 1000 })).rejects.toThrow(/already on the list/);
    await expect(st.addCountLine(t.actor, other.id, { itemId: t.pens.id, locationId: t.main, batchId: null, counted: 1000 })).rejects.toThrow(/not part of this count/);
    await expect(st.saveCounts(t.actor, first.id, [{ lineId: (await t.lines(first.id))[0].id, counted: 1500, reason: null, note: null }])).rejects.toThrow(/whole each/);
    const [found] = await t.lines(other.id);
    await st.saveCounts(t.actor, other.id, [{ lineId: found.id, counted: 4000, reason: "UNRECORDED_RECEIPT", note: null }]);
    await st.submitStocktake(t.actor, other.id);
    await st.approveStocktake(t.actor, other.id, null);
    expect(await t.onHand(t.pens.id, t.ict)).toBe(4);
    await st.cancelStocktake(t.actor, first.id, "Started by mistake");
    expect((await prisma.inventoryStocktake.findUnique({ where: { id: first.id } }))?.status).toBe("CANCELLED");
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("quick count: 40 counted, 50 received, 30 left is 60 used, by one person", async () => {
    const t = await setup();
    await t.receive(t.pens.id, 40);
    await prisma.inventoryCategory.updateMany({ where: { organizationId: t.organizationId }, data: { issueStyle: "SELF_SERVE" } });
    const count = (left: number, seen: number, itemId = t.pens.id) => st.saveQuickCount(t.actor, { locationId: t.main, entries: [{ itemId, seen: seen * 1000, left: left * 1000 }] });
    expect(await count(40, 40)).toMatchObject({ used: 0, more: 0 });
    await t.receive(t.pens.id, 50);
    // Counted against a figure that has since moved: refused, nothing saved.
    await expect(count(30, 40)).rejects.toThrow(/changed while you were counting/);
    const saved = await count(30, 90);
    expect(saved).toMatchObject({ used: 1, more: 0 });
    expect(await t.onHand(t.pens.id)).toBe(30);
    const issue = await prisma.inventoryTransaction.findFirstOrThrow({ where: { organizationId: t.organizationId, type: "ISSUE" }, include: { lines: true } });
    expect(issue).toMatchObject({ reference: saved.number, recipientType: "OTHER", recipientText: "Staff, taken as needed" });
    expect(Number(issue.lines[0].quantity)).toBe(60);
    expect(await prisma.inventoryStocktake.findUniqueOrThrow({ where: { id: saved.id } })).toMatchObject({ status: "APPROVED", transactionId: issue.id });
  });

  it("quick count: more than expected is a correction, never negative use", async () => {
    const t = await setup();
    await t.receive(t.pens.id, 5);
    await t.receive(t.paper.id, 5);
    await prisma.inventoryCategory.updateMany({ where: { organizationId: t.organizationId }, data: { issueStyle: "SELF_SERVE" } });
    const saved = await st.saveQuickCount(t.actor, { locationId: t.main, entries: [{ itemId: t.pens.id, seen: 5000, left: 8000 }, { itemId: t.paper.id, seen: 5000, left: 0 }] });
    expect(saved).toMatchObject({ counted: 2, used: 1, more: 1 });
    expect([await t.onHand(t.pens.id), await t.onHand(t.paper.id)]).toEqual([8, 0]);
    const types = await prisma.inventoryTransaction.findMany({ where: { organizationId: t.organizationId, reference: saved.number }, select: { type: true }, orderBy: { type: "asc" } });
    expect(types.map((x) => x.type)).toEqual(["ISSUE", "STOCKTAKE"]);
  });

  it("quick count: refuses recorded stock, stock for a machine, another register's stock and items in an open count", async () => {
    const t = await setup();
    await t.receive(t.pens.id, 5);
    const entries = [{ itemId: t.pens.id, seen: 5000, left: 4000 }];
    await expect(st.saveQuickCount(t.actor, { locationId: t.main, entries })).rejects.toThrow(/needs a full count/);
    await prisma.inventoryCategory.updateMany({ where: { organizationId: t.organizationId }, data: { issueStyle: "SELF_SERVE" } });
    await expect(st.saveQuickCount({ ...t.actor, within: [] }, { locationId: t.main, entries })).rejects.toThrow(/does not look after/);
    await st.startStocktake(t.actor, { title: "Full", locationIds: [t.main], categoryIds: [], blind: false, notes: null });
    await expect(st.saveQuickCount(t.actor, { locationId: t.main, entries })).rejects.toThrow(/still open/);
    expect(await t.onHand(t.pens.id)).toBe(5);
  });

  it("one item counted by someone who may correct stock: any item, with the reason", async () => {
    const t = await setup();
    await t.receive(t.pens.id, 10);
    const count = (left: number, seen: number, reason: "LOST" | null) => st.saveQuickCount(t.actor, { locationId: t.main, entries: [{ itemId: t.pens.id, seen: seen * 1000, left: left * 1000 }], correct: { reason } });
    await expect(count(8, 10, null)).rejects.toThrow(/Say why/);
    await expect(count(8, 9, "LOST")).rejects.toThrow(/changed while you were counting/);
    expect(await t.onHand(t.pens.id)).toBe(10);
    const saved = await count(8, 10, "LOST");
    expect(await t.onHand(t.pens.id)).toBe(8);
    const posted = await prisma.inventoryTransaction.findMany({ where: { organizationId: t.organizationId, reference: saved.number }, include: { lines: true } });
    expect(posted.map((p) => [p.type, p.lines[0].reason])).toEqual([["STOCKTAKE", "Lost or missing"]]);
    // A matching count is kept as a count and moves nothing.
    const same = await count(8, 8, null);
    expect(await prisma.inventoryStocktake.findUniqueOrThrow({ where: { id: same.id } })).toMatchObject({ status: "APPROVED", transactionId: null });
  });

  it("full count: what staff took is issued, other differences are corrected", async () => {
    const t = await setup();
    await t.receive(t.pens.id, 10);
    await t.receive(t.paper.id, 10);
    const s = await st.startStocktake(t.actor, { title: "Full", locationIds: [t.main], categoryIds: [], blind: false, notes: null });
    const lines = await t.lines(s.id);
    await st.saveCounts(t.actor, s.id, lines.map((l) => ({ lineId: l.id, counted: 7000, reason: l.itemId === t.pens.id ? "USED" : "LOST", note: null })));
    await st.submitStocktake(t.actor, s.id);
    await st.approveStocktake(t.actor, s.id, null);
    const posted = await prisma.inventoryTransaction.findMany({ where: { organizationId: t.organizationId, reference: s.number }, include: { lines: true }, orderBy: { type: "asc" } });
    expect(posted.map((p) => [p.type, p.lines[0].itemId])).toEqual([["ISSUE", t.pens.id], ["STOCKTAKE", t.paper.id]]);
    expect([await t.onHand(t.pens.id), await t.onHand(t.paper.id)]).toEqual([7, 7]);
  });
});
