/** Real use against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("what an order amount is worked out from (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("@/src/modules/inventory/services/stock-engine");
  let use: typeof import("./get-use-facts");
  let stock: typeof import("./get-inventory");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("@/src/modules/inventory/services/stock-engine");
    use = await import("./get-use-facts");
    stock = await import("./get-inventory");
  });

  it("counts issues that stand, by month, and puts stock that is running out on the list", async () => {
    const code = randomUUID().slice(0, 8);
    const organizationId = (await prisma.organization.create({ data: { code, name: `Use ${code}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `u-${code}@example.test`, firstName: "Us", lastName: "Er" } });
    const store = await prisma.location.create({ data: { organizationId, code: `S-${code}`, name: "Store", locationType: "OFFICE" } });
    await prisma.inventoryLocationSetting.create({ data: { locationId: store.id, organizationId, holdsStock: true } });
    const each = await prisma.inventoryUnit.create({ data: { organizationId, code: "EA", name: "Each" } });
    const category = await prisma.inventoryCategory.create({ data: { organizationId, name: "Paper", issueStyle: "SELF_SERVE" } });
    const supplier = await prisma.inventorySupplier.create({ data: { organizationId, name: "Paper Co", leadTimeDays: 21 } });
    const paper = await prisma.inventoryItem.create({ data: { organizationId, sku: "P-1", name: "Paper", categoryId: category.id, baseUnitId: each.id, suppliers: { create: { supplierId: supplier.id, isPreferred: true } } } });
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    const post = (type: "RECEIPT" | "ISSUE", quantity: number, occurredAt: Date) =>
      engine.postStock({
        organizationId, actorUserId: user.id, type, occurredAt,
        ...(type === "ISSUE" ? { recipient: { type: "OTHER", name: "Staff" } } : {}),
        lines: [{ itemId: paper.id, enteredQuantity: quantity * 1000, enteredUnitId: each.id, ...(type === "RECEIPT" ? { toLocationId: store.id } : { fromLocationId: store.id }) }],
      } as never);
    await post("RECEIPT", 100, daysAgo(200));
    await post("ISSUE", 40, daysAgo(150));
    await post("ISSUE", 50, daysAgo(80));
    const wrong = await post("ISSUE", 5, daysAgo(10));
    await engine.reverseStock({ organizationId, actorUserId: user.id, transactionId: wrong.transactionId, reason: "Wrong item" } as never);

    const facts = (await use.loadUseFacts(organizationId, paper.id)).get(paper.id)!;
    expect(facts.months.reduce((n, m) => n + m.quantity, 0)).toBe(90);
    expect(facts).toMatchObject({ issues: 2, leadTimeDays: 21, selfServe: true, lastCounted: null });

    const { rows, counts } = await stock.getRegister(organizationId);
    // 90 in 200 days: 10 left won't last the 35 days it needs.
    expect(rows[0]).toMatchObject({ available: 10, stock: "reorder", lowByUse: true, suggested: Math.ceil((90 / 200) * 111 - 10) });
    expect(rows[0]!.advice!.countFirst).toBe(true);
    expect(counts.attention).toBe(1);
  });
});
