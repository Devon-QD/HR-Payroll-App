/**
 * Stock requests against a THROW-AWAY migrated database (never staging or
 * production). Skipped unless HR_TEST_DATABASE_URL is set; DATABASE_URL must
 * point at the same database. Governance is not switched on there, so these
 * run the route without Workflow Studio (whoever issues stock decides).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/src/modules/audit/services/record-audit-event", () => ({ recordAuditEvent: async () => undefined }));
vi.mock("@/src/modules/governance/services/outbox", () => ({ deliverSoon: async () => undefined }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("stock requests (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./stock-engine");
  let rq: typeof import("./requests");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./stock-engine");
    rq = await import("./requests");
  });

  async function setup() {
    const code = randomUUID().slice(0, 8);
    const org = await prisma.organization.create({ data: { code, name: `Requests ${code}` } });
    const organizationId = org.id;
    const asker = await prisma.user.create({ data: { organizationId, email: `a-${code}@example.test`, firstName: "Ana", lastName: "Asker" } });
    const officer = await prisma.user.create({ data: { organizationId, email: `o-${code}@example.test`, firstName: "Ola", lastName: "Officer" } });
    const employee = await prisma.employee.create({ data: { organizationId, employeeNumber: `E${code}`, firstName: "Ana", lastName: "Asker", employmentType: "PERMANENT", hireDate: new Date("2020-01-01") } });
    const loc = async (name: string) => {
      const l = await prisma.location.create({ data: { organizationId, code: `${name}-${code}`, name, locationType: "OFFICE" } });
      await prisma.inventoryLocationSetting.create({ data: { locationId: l.id, organizationId, holdsStock: true } });
      return l.id;
    };
    const main = await loc("Main store");
    const annex = await loc("Annex");
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const cat = await prisma.inventoryCategory.create({ data: { organizationId, name: "Toner" } });
    const toner = await prisma.inventoryItem.create({ data: { organizationId, sku: "T-1", name: "HP 230A toner", categoryId: cat.id, baseUnitId: each.id } });
    const receive = (qty: number, locationId = main) =>
      engine.postStock({ organizationId, actorUserId: officer.id, type: "RECEIPT", lines: [{ itemId: toner.id, enteredQuantity: qty * 1000, enteredUnitId: each.id, toLocationId: locationId, unitCost: "500" }] });
    const balance = async (locationId = main) => {
      const b = await prisma.inventoryBalance.findFirst({ where: { itemId: toner.id, locationId } });
      return { onHand: Number(b?.onHand ?? 0), reserved: Number(b?.reserved ?? 0) };
    };
    const request = (id: string) => prisma.inventoryRequest.findUniqueOrThrow({ where: { id }, include: { lines: { include: { reservations: true } }, transactions: { select: { type: true } } } });
    return {
      organizationId, main, annex, toner, receive, balance, request,
      asker: { organizationId, userId: asker.id }, officer: { organizationId, userId: officer.id }, employeeId: employee.id,
    };
  }

  it("asks, is approved, holds the stock, then gives it out against the hold", async () => {
    const t = await setup();
    await t.receive(5);
    const asked = await rq.createRequest(t.asker, { employeeId: t.employeeId, lines: [{ itemId: t.toner.id, quantity: 2000 }] });
    expect(asked.ok).toBe(true);
    if (!asked.ok) return;
    expect(asked.number).toMatch(/^REQ-\d{4}-00001$/);
    expect((await t.request(asked.requestId)).status).toBe("PENDING");
    expect(await t.balance()).toEqual({ onHand: 5, reserved: 0 });

    // The person who asked cannot approve their own request.
    expect(await rq.decideRequest(t.asker, { requestId: asked.requestId, approve: true })).toMatchObject({ ok: false });

    const approved = await rq.decideRequest(t.officer, { requestId: asked.requestId, approve: true });
    expect(approved.ok).toBe(true);
    expect(await t.balance()).toEqual({ onHand: 5, reserved: 2 });
    // Holding again is a no-op: nothing more is needed.
    await rq.reserveForRequest(t.officer, asked.requestId);
    expect(await t.balance()).toEqual({ onHand: 5, reserved: 2 });

    const issued = await rq.issueRequest(t.officer, { requestId: asked.requestId });
    expect(issued.ok).toBe(true);
    const done = await t.request(asked.requestId);
    expect(done.status).toBe("ISSUED");
    expect(Number(done.lines[0]!.issued)).toBe(2);
    expect(done.transactions.map((x) => x.type).sort()).toEqual(["ISSUE", "RESERVE"]);
    expect(await t.balance()).toEqual({ onHand: 3, reserved: 0 });
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("holds what there is, gives that out, and closes the rest back to the shelf", async () => {
    const t = await setup();
    await t.receive(1, t.annex);
    const asked = await rq.createRequest(t.asker, { employeeId: t.employeeId, lines: [{ itemId: t.toner.id, quantity: 3000 }], locationId: t.main });
    if (!asked.ok) throw new Error(asked.message);
    const approved = await rq.decideRequest(t.officer, { requestId: asked.requestId, approve: true });
    expect(approved.message).toMatch(/waits for more stock/);
    expect(await t.balance(t.annex)).toEqual({ onHand: 1, reserved: 1 });

    // More arrives at the main store: issuing tops up the hold first.
    await t.receive(1, t.main);
    const issued = await rq.issueRequest(t.officer, { requestId: asked.requestId });
    expect(issued.message).toMatch(/the rest waits/);
    const partly = await t.request(asked.requestId);
    expect(partly.status).toBe("APPROVED");
    expect(Number(partly.lines[0]!.issued)).toBe(2);

    // The person can no longer withdraw it; the officer closes what is left.
    expect(await rq.closeRequest(t.asker, { requestId: asked.requestId, mode: "withdraw" })).toMatchObject({ ok: false });
    expect(await rq.closeRequest(t.officer, { requestId: asked.requestId, mode: "close" })).toMatchObject({ ok: false });
    expect(await rq.closeRequest(t.officer, { requestId: asked.requestId, mode: "close", note: "No more on order." })).toMatchObject({ ok: true });
    expect((await t.request(asked.requestId)).status).toBe("CLOSED");
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });

  it("withdrawing an approved request releases the hold; declining needs a reason", async () => {
    const t = await setup();
    await t.receive(4);
    const first = await rq.createRequest(t.asker, { employeeId: t.employeeId, lines: [{ itemId: t.toner.id, quantity: 3000 }] });
    const second = await rq.createRequest(t.asker, { employeeId: t.employeeId, lines: [{ itemId: t.toner.id, quantity: 1000 }] });
    if (!first.ok || !second.ok) throw new Error("not created");
    await rq.decideRequest(t.officer, { requestId: first.requestId, approve: true });
    expect(await t.balance()).toEqual({ onHand: 4, reserved: 3 });
    expect(await rq.closeRequest(t.asker, { requestId: first.requestId, mode: "withdraw" })).toMatchObject({ ok: true });
    expect(await t.balance()).toEqual({ onHand: 4, reserved: 0 });
    expect((await t.request(first.requestId)).transactions.map((x) => x.type).sort()).toEqual(["RELEASE", "RESERVE"]);

    expect(await rq.decideRequest(t.officer, { requestId: second.requestId, approve: false })).toMatchObject({ ok: false });
    expect(await rq.decideRequest(t.officer, { requestId: second.requestId, approve: false, note: "Use the shared printer." })).toMatchObject({ ok: true });
    expect((await t.request(second.requestId)).status).toBe("REJECTED");
    expect(await engine.reconcileBalances(t.organizationId)).toEqual([]);
  });
});
