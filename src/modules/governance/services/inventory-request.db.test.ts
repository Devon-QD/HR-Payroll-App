/** Stock requests on a Workflow Studio route, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { day, makeDbOrg, type Who } from "./db-fixture";

vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("stock requests on Workflow Studio (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  let rq: typeof import("@/src/modules/inventory/services/requests");
  let stock: typeof import("@/src/modules/inventory/services/stock-engine");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    templates = await import("./templates");
    setup = await import("./authority-setup");
    rq = await import("@/src/modules/inventory/services/requests");
    stock = await import("@/src/modules/inventory/services/stock-engine");
  });

  const NOW = new Date("2026-12-19T12:00:00.000Z");
  async function ready() {
    const o = await makeDbOrg(prisma);
    const actor = (who: Who) => ({ userId: o.user[who], organizationId: o.organizationId });
    const made = await templates.createTemplate(actor("gm"), { name: "Stock requests", family: "inventory", graph: linearGraph([stage({ key: "a", action: "APPROVE" })]) });
    if (!made.ok) throw new Error(made.message);
    expect(await templates.publishDraft(actor("gm"), { templateId: made.templateId, org: await loadOrgSnapshot(o.organizationId) })).toMatchObject({ ok: true });
    expect(await setup.setRules(actor("gm"), [{ kind: "WORKFLOW", contextCode: "inventory.request", scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }])).toMatchObject({ ok: true });
    await prisma.domainSetting.create({ data: { organizationId: o.organizationId, settingCode: "workflow.engine", name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: "GOVERNANCE" } } });

    const place = await prisma.location.create({ data: { organizationId: o.organizationId, code: `store-${o.organizationId.slice(-6)}`, name: "Store", locationType: "OFFICE" } });
    await prisma.inventoryLocationSetting.create({ data: { locationId: place.id, organizationId: o.organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId: o.organizationId, code: "EA", name: "Each" } });
    const cat = await prisma.inventoryCategory.create({ data: { organizationId: o.organizationId, name: "Toner" } });
    const toner = await prisma.inventoryItem.create({ data: { organizationId: o.organizationId, sku: "T-1", name: "HP 230A toner", categoryId: cat.id, baseUnitId: each.id } });
    await stock.postStock({ organizationId: o.organizationId, actorUserId: o.user.gm, type: "RECEIPT", lines: [{ itemId: toner.id, enteredQuantity: 4000, enteredUnitId: each.id, toLocationId: place.id }] });
    const ask = () => rq.createRequest(actor("ao1"), { employeeId: o.employee.ao1, lines: [{ itemId: toner.id, quantity: 2000 }], now: NOW });
    const task = (id: string) => prisma.workflowTask.findFirstOrThrow({ where: { instance: { subjectId: id }, status: "PENDING" } });
    const reserved = async () => Number((await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: toner.id } })).reserved);
    return { o, actor, ask, task, reserved };
  }

  it("goes through its route; approval is recorded on the request, then the stock is held", async () => {
    const t = await ready();
    const asked = await t.ask();
    if (!asked.ok) throw new Error(asked.message);
    const request = await prisma.inventoryRequest.findUniqueOrThrow({ where: { id: asked.requestId } });
    expect(request).toMatchObject({ status: "PENDING", governed: true });
    expect(await prisma.workflowInstance.findFirst({ where: { subjectId: asked.requestId } })).toMatchObject({ engineVersion: 2, subjectType: "InventoryRequest" });
    // Without a route decision, whoever issues stock cannot decide it directly.
    expect(await rq.decideRequest(t.actor("gm"), { requestId: asked.requestId, approve: true })).toMatchObject({ ok: false });

    const task = await t.task(asked.requestId);
    const decided = await engine.decideTask({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user.sup, decision: "COMPLETE", comment: null, now: NOW });
    expect(decided).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect((await prisma.inventoryRequest.findUniqueOrThrow({ where: { id: asked.requestId } })).status).toBe("APPROVED");
    expect(await t.reserved()).toBe(0);
    await rq.reserveForRequest(t.actor("sup"), asked.requestId);
    expect(await t.reserved()).toBe(2);
  });

  it("withdrawing while it waits cancels the route", async () => {
    const t = await ready();
    const asked = await t.ask();
    if (!asked.ok) throw new Error(asked.message);
    expect(await rq.closeRequest(t.actor("ao1"), { requestId: asked.requestId, mode: "withdraw" })).toMatchObject({ ok: true });
    expect((await prisma.inventoryRequest.findUniqueOrThrow({ where: { id: asked.requestId } })).status).toBe("CANCELLED");
    expect(await prisma.workflowTask.count({ where: { instance: { subjectId: asked.requestId }, status: "PENDING" } })).toBe(0);
  });
});
